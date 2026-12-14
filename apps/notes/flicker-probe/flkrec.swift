// 「软件偶尔闪一下」（task-47ku6）：逐帧录一个窗口（ScreenCaptureKit），找「一大块突然变色、几帧内又变回来」的帧。
// task-b1xpz 起：FLK_FPS 定每秒最多几帧（默认 120，ProMotion 屏）；FLK_MP4=1 同时把每一帧写进 rec.mp4（HEVC，带真时间戳，慢放用 ffmpeg setpts）；
// frames.csv 多记每一帧离上一帧多久（ms），算掉帧；FLK_STILL=1 只拍一张 still.png 就退（试有没有录屏权限、看窗口后面透出什么）。
// 编：swiftc -O flkrec.swift -o flkrec。用法：flkrec <pid> <输出目录> <秒数>；输出目录的上一层出现 STOP 文件就停（scene.spec.ts 收尾时写）。
// 要有录屏权限：ssh 里起没有，在测试机上让「终端」起（open -g -a Terminal <.command>），见 docs/DEVELOPMENT.md「闪烁录屏」。
// 输出：events.csv（每个候选：墙钟秒、帧号、变了的格子数、几帧后回来、存的图）、frames.csv（变了 8 格以上的每一帧）、stats.csv（每秒帧数）、候选前后帧的 PNG
import AppKit
import AVFoundation
import CoreMedia
import CoreVideo
import Foundation
import ScreenCaptureKit

let args = CommandLine.arguments
guard args.count >= 4, let pid = Int32(args[1]), let secs = Double(args[3]) else {
  print("用法：flkrec <pid> <输出目录> <秒数>")
  exit(2)
}
let outDir = URL(fileURLWithPath: args[2])
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
let stopFile = outDir.deletingLastPathComponent().appendingPathComponent("STOP").path

let GW = 64, GH = 40
let env = ProcessInfo.processInfo.environment
let FPS = Int32(env["FLK_FPS"] ?? "120") ?? 120
let STILL = env["FLK_STILL"] == "1"
let MP4 = env["FLK_MP4"] == "1"
let OUTW = Int(env["FLK_W"] ?? "1280") ?? 1280

final class Frame {
  let t: Double
  let n: Int
  let w: Int, h: Int
  let bytes: [UInt8]  // BGRA
  let grid: [Float]  // GW*GH*3
  init(t: Double, n: Int, w: Int, h: Int, bytes: [UInt8], grid: [Float]) {
    self.t = t; self.n = n; self.w = w; self.h = h; self.bytes = bytes; self.grid = grid
  }
}

func savePNG(_ f: Frame, _ name: String) {
  var data = f.bytes
  let cs = CGColorSpaceCreateDeviceRGB()
  let info = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
  data.withUnsafeMutableBytes { p in
    guard let ctx = CGContext(data: p.baseAddress, width: f.w, height: f.h, bitsPerComponent: 8, bytesPerRow: f.w * 4, space: cs, bitmapInfo: info.rawValue),
      let img = ctx.makeImage()
    else { return }
    let rep = NSBitmapImageRep(cgImage: img)
    if let png = rep.representation(using: .png, properties: [:]) {
      try? png.write(to: outDir.appendingPathComponent(name))
    }
  }
}

final class Rec: NSObject, SCStreamOutput, SCStreamDelegate {
  var ring: [Frame] = []
  var n = 0
  var busy = [Float](repeating: 0, count: GW * GH)  // 每格最近变动的频度（视频那块一直在变）
  var pending: [(start: Frame, prev: Frame, cells: [Int], waited: Int)] = []
  var events = ""
  var frameLog = "t,frame,over22,over40\n"
  var gaps = "t,frame,gap_ms\n"
  var lastT = 0.0
  var writer: AVAssetWriter? = nil
  var input: AVAssetWriterInput? = nil
  var started = false
  var stillDone = false
  var lastSaveAt = 0.0
  var perSec: [Int: Int] = [:]
  var saved = 0
  let q = DispatchQueue(label: "rec")
  let framesQ = DispatchQueue(label: "frames")

  func diff(_ a: [Float], _ b: [Float], _ c: Int) -> Float {
    let i = c * 3
    return (abs(a[i] - b[i]) + abs(a[i + 1] - b[i + 1]) + abs(a[i + 2] - b[i + 2])) / 3
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen, sb.isValid,
      let atts = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
      let raw = atts.first?[.status] as? Int, SCFrameStatus(rawValue: raw) == .complete,
      let pb = CMSampleBufferGetImageBuffer(sb)
    else { return }
    let now = Date().timeIntervalSince1970
    if MP4, let inp = input, let w = writer {
      if !started {
        w.startWriting()
        w.startSession(atSourceTime: CMSampleBufferGetPresentationTimeStamp(sb))
        started = true
      }
      if inp.isReadyForMoreMediaData { inp.append(sb) }
    }
    if lastT > 0 { gaps += String(format: "%.4f,%d,%.2f\n", now, n + 1, (now - lastT) * 1000) }
    lastT = now
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb), bpr = CVPixelBufferGetBytesPerRow(pb)
    let base = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self)
    var bytes = [UInt8](repeating: 0, count: w * h * 4)
    var grid = [Float](repeating: 0, count: GW * GH * 3)
    var cnt = [Float](repeating: 0, count: GW * GH)
    bytes.withUnsafeMutableBufferPointer { dst in
      for y in 0..<h {
        let row = base + y * bpr
        memcpy(dst.baseAddress! + y * w * 4, row, w * 4)
        let gy = min(GH - 1, y * GH / h)
        if y % 2 != 0 { continue }
        var x = 0
        while x < w {
          let gx = min(GW - 1, x * GW / w)
          let c = gy * GW + gx
          let p = row + x * 4
          grid[c * 3] += Float(p[2]); grid[c * 3 + 1] += Float(p[1]); grid[c * 3 + 2] += Float(p[0])
          cnt[c] += 1
          x += 2
        }
      }
    }
    CVPixelBufferUnlockBaseAddress(pb, .readOnly)
    for c in 0..<(GW * GH) where cnt[c] > 0 { grid[c * 3] /= cnt[c]; grid[c * 3 + 1] /= cnt[c]; grid[c * 3 + 2] /= cnt[c] }
    n += 1
    let f = Frame(t: now, n: n, w: w, h: h, bytes: bytes, grid: grid)
    if STILL && !stillDone {
      stillDone = true
      savePNG(f, "still.png")
      print("拍好 still.png", w, h)
      exit(0)
    }
    perSec[Int(now), default: 0] += 1
    analyze(f)
    ring.append(f)
    if ring.count > 24 { ring.removeFirst() }
  }

  func analyze(_ f: Frame) {
    guard let prev = ring.last else { return }
    let total = GW * GH
    // 跟进还没定的候选：变了的那些格子是不是回到了变之前的样子
    var keep: [(start: Frame, prev: Frame, cells: [Int], waited: Int)] = []
    for var p in pending {
      p.waited += 1
      let back = p.cells.filter { diff(f.grid, p.prev.grid, $0) < 10 }.count
      if Float(back) >= Float(p.cells.count) * 0.8 {
        report(p.start, p.prev, f, p.cells.count, p.waited, "flash")
      } else if p.waited >= 8 {
        // 没回来：整块换了样子（开菜单、切标签这种）；大的也记一笔，不存图
        if p.cells.count >= total / 5 { events += String(format: "%.3f,%d,%d,%d,change,\n", p.start.t, p.start.n, p.cells.count, -1) }
      } else {
        keep.append(p)
      }
    }
    pending = keep
    var cells: [Int] = []
    var o40 = 0
    for c in 0..<total {
      let d = diff(f.grid, prev.grid, c)
      busy[c] = busy[c] * 0.97 + (d > 20 ? 0.03 : 0)
      if d > 40 { o40 += 1 }
      if d > 22 && busy[c] < 0.25 { cells.append(c) }
    }
    if cells.count >= 8 || o40 >= 8 { frameLog += String(format: "%.3f,%d,%d,%d\n", f.t, f.n, cells.count, o40) }
    if cells.count >= max(24, total / 60) { pending.append((start: f, prev: prev, cells: cells, waited: 0)) }
  }

  func report(_ start: Frame, _ prev: Frame, _ back: Frame, _ count: Int, _ waited: Int, _ kind: String) {
    var name = ""
    if saved < 300 {
      saved += 1
      name = "ev\(start.n)"
      let s = start, p = prev, b = back
      let before = ring.filter { $0.n >= p.n - 2 && $0.n <= p.n }
      q.async {
        for fr in before { savePNG(fr, "\(name)-a\(fr.n).png") }
        savePNG(s, "\(name)-x\(s.n).png")
        savePNG(b, "\(name)-b\(b.n).png")
      }
    }
    events += String(format: "%.3f,%d,%d,%d,%@,%@\n", start.t, start.n, count, waited, kind, name)
    fflush(stdout); print(String(format: "候选 %@ t=%.3f 帧 %d 格 %d %d 帧后回来 %@", kind, start.t, start.n, count, waited, name))
  }

  func flush() { framesQ.sync { flushNow() } }
  func flushNow() {
    let ev = "t,frame,cells,back_after,kind,png\n" + events
    try? ev.write(to: outDir.appendingPathComponent("events.csv"), atomically: true, encoding: .utf8)
    let st = "sec,frames\n" + perSec.keys.sorted().map { "\($0),\(perSec[$0]!)" }.joined(separator: "\n")
    try? st.write(to: outDir.appendingPathComponent("stats.csv"), atomically: true, encoding: .utf8)
    try? frameLog.write(to: outDir.appendingPathComponent("frames.csv"), atomically: true, encoding: .utf8)
    try? gaps.write(to: outDir.appendingPathComponent("gaps.csv"), atomically: true, encoding: .utf8)
  }
  func finish() async {
    guard let w = writer, started else { return }
    input?.markAsFinished()
    await w.finishWriting()
  }
}

// 先连上窗口服务器（不然存 PNG 时 CoreGraphics 没初始化会崩）
_ = NSApplication.shared
_ = CGMainDisplayID()
let rec = Rec()
Task {
  do {
    var win: SCWindow? = nil
    for _ in 0..<120 {
      let c = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
      win = c.windows.filter { $0.owningApplication?.processID == pid && $0.frame.width > 600 }.max { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }
      if win != nil { break }
      try await Task.sleep(nanoseconds: 500_000_000)
    }
    guard let w = win else { print("找不到 pid \(pid) 的窗口"); exit(3) }
    print("录窗口", w.title ?? "", w.frame)
    let cfg = SCStreamConfiguration()
    cfg.width = OUTW
    cfg.height = Int(Double(OUTW) * Double(w.frame.height) / Double(w.frame.width))
    cfg.minimumFrameInterval = CMTime(value: 1, timescale: FPS)
    cfg.pixelFormat = kCVPixelFormatType_32BGRA
    cfg.queueDepth = 8
    cfg.showsCursor = false
    if MP4 {
      let wr = try AVAssetWriter(outputURL: outDir.appendingPathComponent("rec.mp4"), fileType: .mp4)
      let inp = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.hevc, AVVideoWidthKey: cfg.width, AVVideoHeightKey: cfg.height])
      inp.expectsMediaDataInRealTime = true
      wr.add(inp)
      rec.writer = wr
      rec.input = inp
    }
    let s = SCStream(filter: SCContentFilter(desktopIndependentWindow: w), configuration: cfg, delegate: rec)
    try s.addStreamOutput(rec, type: .screen, sampleHandlerQueue: rec.framesQ)
    try await s.startCapture()
    let t0 = Date()
    while Date().timeIntervalSince(t0) < secs && !FileManager.default.fileExists(atPath: stopFile) {
      try await Task.sleep(nanoseconds: 1_000_000_000)
      rec.flush()
    }
    try? await s.stopCapture()
    rec.flush()
    await rec.finish()
    print("录完，帧数", rec.n)
    exit(0)
  } catch {
    rec.flush()
    print("出错", error)
    exit(1)
  }
}
RunLoop.main.run()
