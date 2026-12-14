/**
 * 写了宽的图（![说明|300]、![[图.png|300]]）照写的宽，但也守「原比例、最高 --img-max」：很高的竖图被最高卡住时宽跟着按比例缩，
 * 不在两边留空（读出原图多大以后把最宽改成「这一栏、写的宽、最高 × 宽高比」里最小的那个）。文档里（md-widgets.ts）和导出 PDF（md-render.tsx）共用
 */
export function fitWrittenWidth(el: HTMLImageElement | HTMLVideoElement, width: number) {
  el.style.width = `${width}px`
  el.style.maxWidth = '100%'
  const fit = () => {
    const w = el instanceof HTMLImageElement ? el.naturalWidth : el.videoWidth
    const h = el instanceof HTMLImageElement ? el.naturalHeight : el.videoHeight
    // 不限高的那几种（「我框的」、课程关键画面）照写的宽
    if (w > 0 && h > 0 && getComputedStyle(el).maxHeight !== 'none') el.style.maxWidth = `min(100%, calc(var(--img-max) * ${(w / h).toFixed(4)}))`
  }
  if (el instanceof HTMLImageElement) {
    if (el.complete) fit()
    el.addEventListener('load', fit)
  } else el.addEventListener('loadedmetadata', fit)
}
