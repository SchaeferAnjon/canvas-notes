/**
 * AI 回答排版和出图（task-5rk3i）的样本回答：同一段 SVM 讲解，假 AI（CN_FAKE_SCRIPT）照原样吐出来。
 * MATH：照用户给的验收目标图打的那段（分步小标题、整行公式、\underbrace 下的中文、列表里夹行内公式、加粗的关键句、代入数字一行一行推）。
 * FIG：设计页那段「支持向量机在找什么」，中间夹一张能拖的图（```html），图里只用 --cn-* 颜色变量。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const MATH_ANSWER = String.raw`## 支持向量机的扩展：软间隔

### 第三步：松弛变量 $\xi$，给每个点打一个分

真实数据里总有几个点站错。给每个点一个松弛变量 $\xi_i \ge 0$，表示它离自己那边的路沿还差多少：

$$\xi_i = \max\bigl(0,\ 1 - y_i(w \cdot x_i + b)\bigr)$$

拿红框那个病人算一下，它的 $y_i(w \cdot x_i + b) = -1.33$：

$$\xi = \max(0,\ 1 - (-1.33)) = 2.33$$

再看一个站对了的点，$y_i(w \cdot x_i + b) = 2.33$：

$$\xi = \max(0,\ 1 - 2.33) = 0$$

达标了，不扣分。所以 $\xi$ 就是一张罚分表，**每个点自动算出一个分数**：

- $\xi = 0$：在马路外面，守规矩
- $0 < \xi < 1$：站到马路上了，但还在自己这边
- $\xi > 1$：跑到对面，被分错了

### 第四步：罚款力度 $C$，和课程一的代价函数是一回事

把罚分加进目标函数：

$$J(w,b) = \frac{1}{2}w^2 + C\sum_i \xi_i$$

对照一下你学过的逻辑回归代价函数（cost function）：

$$J(w,b) = \underbrace{\frac{1}{m}\sum_i L_i}_{\text{预测误差}} + \underbrace{\frac{\lambda}{2m}\sum_j w_j^2}_{\text{正则化}}$$

两者结构完全一样，都是**误差 + 正则化**：

- $\sum \xi_i$ 相当于误差项，在 SVM 里叫**合页损失（hinge loss）**
- $\frac{1}{2}w^2$ 相当于正则化项
- $C$ 放在误差项前面，$\lambda$ 放在正则化项前面，所以 **$C$ 大，就相当于 $\lambda$ 小**

**代入数字。** 用当前这条马路：$\frac{1}{2}w^2 = \frac{1}{2} \times \frac{4}{9} = 0.22$，罚分总和 $\sum \xi = 2.33$。

$$C = 0.1:\quad J = 0.22 + 0.1 \times 2.33 = 0.46$$

罚款便宜，模型更在乎马路宽，基本不理会这个捣乱的病人。

$$C = 100:\quad J = 0.22 + 100 \times 2.33 = 233.2$$

罚款太贵，模型会拼命挪动分界线去减少罚分，哪怕马路变窄。如果这个病人其实是测量出错，模型就被它带偏了，这就是过拟合（overfitting）。`

/** 能拖的图：拖 C 的滑块看路宽、拖红框那个点看 ξ（设计页原型里那张，颜色只用 --cn-*） */
export const FIG_HTML = readFileSync(join(__dirname, 'svm-road.html'), 'utf8').trim()

export const FIG_ANSWER = [
  '## 支持向量机在找什么',
  '',
  '支持向量机（SVM）要在两类点之间画一条分界线，而且要让这条线**离两边最近的点尽量远**。离线最近的那几个点叫**支持向量**，线两边空出来的那一条叫**间隔**。',
  '',
  '可以把它想成在两排房子中间修一条马路：',
  '',
  '- 马路的中线就是分界线 $w \\cdot x + b = 0$；',
  '- 两边的路沿是 $w \\cdot x + b = \\pm 1$；',
  '- 路宽等于 $2/\\|w\\|$，所以想让路最宽，就是让 $\\|w\\|$ 最小。',
  '',
  '下图画的是这条马路：',
  '',
  '```html',
  FIG_HTML,
  '```',
  '',
  '拖 C 的滑块看路宽怎么变，拖红框那个点看它的罚分。',
  '',
  '### 写成一道题',
  '',
  '每个点都要站在自己那一边的路沿外面：',
  '',
  '$$y_i\\,(w \\cdot x_i + b) \\ge 1, \\qquad i = 1, \\dots, n$$',
  '',
  '满足这个条件时，求',
  '',
  '$$\\min_{w,b}\\ \\tfrac{1}{2}\\|w\\|^2$$',
].join('\n')

/** 静态的 svg 图（数轴上两类点和分界线） */
export const SVG_FIG = [
  '<svg viewBox="0 0 320 120" xmlns="http://www.w3.org/2000/svg" font-size="12">',
  '  <line x1="10" y1="60" x2="310" y2="60" stroke="var(--cn-text-2)"/>',
  '  <line x1="160" y1="15" x2="160" y2="105" stroke="var(--cn-acc)" stroke-width="2" stroke-dasharray="5 4"/>',
  '  <circle cx="60" cy="60" r="7" fill="var(--cn-c1)"/><circle cx="100" cy="60" r="7" fill="var(--cn-c1)"/>',
  '  <rect x="213" y="53" width="14" height="14" fill="var(--cn-c2)"/><rect x="253" y="53" width="14" height="14" fill="var(--cn-c2)"/>',
  '  <text x="160" y="12" text-anchor="middle" fill="var(--cn-text)">分界线</text>',
  '</svg>',
].join('\n')

export const SVG_ANSWER = ['数轴上的两类点：', '', '```svg', SVG_FIG, '```', '', '中间那条虚线就是分界线。'].join('\n')

/** 图里排公式（软件自带的 KaTeX）：拖 ‖w‖ 看路宽，公式跟着变 */
export const TEX_HTML = readFileSync(join(__dirname, 'tex-fig.html'), 'utf8').trim()
export const TEX_ANSWER = ['路宽和 ‖w‖ 的关系写成公式就是这样：', '', '```html', TEX_HTML, '```', '', '拖 ‖w‖ 的滑块，看路宽怎么跟着变。'].join('\n')
