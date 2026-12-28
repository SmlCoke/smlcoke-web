# 多元线性回归模型 Part 2

## I. 投影矩阵与拟合值

### 1.1 帽子矩阵

根据之前得到的回归系数估计量，

$$\hat{\boldsymbol\beta}
=(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top\mathbf y.$$

我们将其代回回归模型，得到拟合值向量：

$$\begin{aligned}
\hat{\mathbf y}
&=\mathbf X\hat{\boldsymbol\beta}\\
&=\mathbf X(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\mathbf y.
\end{aligned}$$

定义

$$\boxed{
\mathbf H=
\mathbf X(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top.
}$$

则

$$\boxed{\hat{\mathbf y}=\mathbf H\mathbf y.}$$

这个 $\mathbf H$ 就是我们之前研究的**正交投影矩阵**。

在回归分析中，它还有一个非常形象的名称：**帽子矩阵（Hat Matrix）**。

因为它给 $\mathbf y$ 戴上了一顶帽子，变成了 $\hat{\mathbf y}$。

这里的 $\hat{\mathbf{y}}$：

* 既是 $\mathbf y$ 的正交投影；
* 同时也是**拟合值**。

这里务必区分：

$$\underbrace{
(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top
}_{\mathbf X^+}$$

与

$$\underbrace{
\mathbf X(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top
}_{\mathbf H}.$$

在列满秩条件下，前者是 $\mathbf X$ 的 Moore–Penrose 伪逆。

| 矩阵 | 维度 | 输入 | 输出 | 作用 |
|---|---|---|---|---|
| $\mathbf X$ | $n\times(p+1)$ | 回归系数 | 线性拟合向量 | 从系数得到拟合值 |
| $\mathbf X^+$ | $(p+1)\times n$ | 观测向量 | $\hat{\boldsymbol\beta}$ | 求解最小二乘系数 |
| $\mathbf H$ | $n\times n$ | 观测向量 | $\hat{\mathbf y}$ | 执行正交投影 |

它们之间的关系可以表示为：

```mermaid
flowchart LR
    A["观测向量 y<br/>n 维"] -->|"乘以 X⁺"| B["回归系数估计 β̂<br/>p+1 维"]
    B -->|"乘以 X"| C["拟合向量 ŷ<br/>n 维"]
    A -->|"直接乘以 H"| C
```

即

$$\boxed{
\mathbf H=\mathbf X\mathbf X^+.
}$$

> 还有一个很有意思的性质：
> 
> $$\mathbf X^+\mathbf X=\mathbf I_{p+1},$$
> 
> 但是通常
> 
> $$\mathbf X\mathbf X^+=\mathbf H\ne\mathbf I_n.$$

### 1.2 正交投影矩阵的五个重要性质

以下性质是后续推导各种统计量的基础。

#### 性质一：对称性（Symmetry）

$$\boxed{\mathbf H^\top=\mathbf H.}$$

证明：

$$\begin{aligned}
\mathbf H^\top
&=[\mathbf X(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top]^\top\\
&=\mathbf X[(\mathbf X^\top\mathbf X)^{-1}]^\top
\mathbf X^\top\\
&=\mathbf H.
\end{aligned}$$

#### 性质二：幂等性（Idempotence）

$$\boxed{\mathbf H^2=\mathbf H.}$$

证明：

$$\begin{aligned}
\mathbf H^2
={}&\mathbf X(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\mathbf X
(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top\\
={}&\mathbf X(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\\
={}&\mathbf H.
\end{aligned}$$

这个性质的几何意义非常直观。

第一次投影之后，

$$\hat{\mathbf y}=\mathbf H\mathbf y$$

已经**位于目标子空间内**。

**因此再次投影不改变结果**：

$$\mathbf H\hat{\mathbf y}=\hat{\mathbf y}.$$

一般而言，一个实矩阵是欧氏空间中的正交投影矩阵，当且仅当它同时满足对称性和幂等性。

#### 性质三：保持列空间中的向量不变

$$\boxed{\mathbf H\mathbf X=\mathbf X.}$$

证明：

$$\mathbf H\mathbf X
=\mathbf X(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\mathbf X
=\mathbf X.$$

因此对任意 $\mathbf b$，有

$$\mathbf H(\mathbf X\mathbf b)=\mathbf X\mathbf b.$$

几何上，任何**原本就位于目标子空间中的向量**，经过正交投影后保持不变。

#### 性质四：特征值只能是 0 或 1

设

$$\mathbf H\mathbf v=\lambda\mathbf v,
\qquad \mathbf v\ne\mathbf 0.$$

根据幂等性，

$$\mathbf H^2\mathbf v=\mathbf H\mathbf v.$$

因此

$$\lambda^2\mathbf v=\lambda\mathbf v.$$

即

$$\lambda(\lambda-1)=0.$$

所以

$$\boxed{\lambda\in\{0,1\}.}$$

对应的几何意义很鲜明：

1. 位于 $\mathcal C(\mathbf X)$ 中的向量被完整保留，对应特征值 1；
2. 位于 $\mathcal C(\mathbf X)^\perp$，即 $\mathcal C(\mathbf X)$ 的**正交补空间**中的向量被映射为零向量，对应特征值 0。

#### 性质五：秩与迹相等

由于正交投影矩阵只有 0 和 1 两种可能的特征值，**并且可以正交对角化**，因此

$$\operatorname{tr}(\mathbf H)
=\operatorname{rank}(\mathbf H).$$

而投影目标子空间维数为 $p+1$，所以

$$\boxed{
\operatorname{tr}(\mathbf H)
=\operatorname{rank}(\mathbf H)
=p+1.
}$$

也可以利用迹的循环不变性直接证明：

$$\begin{aligned}
\operatorname{tr}(\mathbf H)
&=\operatorname{tr}
[\mathbf X(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top]\\
&=\operatorname{tr}
[(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top\mathbf X]\\
&=\operatorname{tr}(\mathbf I_{p+1})\\
&=p+1.
\end{aligned}$$

**解释 $\sigma^2$ 的最小二乘估计**这个性质将在时发挥关键作用。

---

## II. 拟合值、残差平方和与 $\sigma^2$ 的最小二乘估计

拟合值向量：

$$\hat{\mathbf{y}}=\mathbf X\hat{\boldsymbol\beta}=\mathbf H\mathbf y$$

回归方程：

$$\hat r(\mathbf x)=\beta_0 + \beta_1 \mathbf{x}_1 + \cdots + \beta_p \mathbf{x}_p.$$

### 2.1 随机误差与残差

首先，需要严格区分两个概念。

**真实随机误差（Error）** 为

$$\boxed{
\boldsymbol\varepsilon=\mathbf y-\mathbf X\boldsymbol\beta.
}$$

**样本残差（Residual）** 为

$$\boxed{
\mathbf e=\mathbf y-\mathbf X\hat{\boldsymbol\beta}.
}$$

**正交投影理论保证的是样本残差**满足

$$\mathbf X^\top\mathbf e=\mathbf X^\top (\mathbf{y-X\hat{\boldsymbol\beta}})=\mathbf 0.$$

真实误差向量一般并不满足

$$\mathbf X^\top\boldsymbol\varepsilon=\mathbf 0.$$

即使误差具有零均值，也只能够保证固定设计下

$$E[\mathbf X^\top\boldsymbol\varepsilon]=\mathbf 0.$$

一个是样本层面的严格代数恒等式，一个是总体层面的期望性质。

---

### 2.2 残差投影矩阵

由于

$$\hat{\mathbf y}=\mathbf H\mathbf y,$$

这里的 $\hat{\mathbf{y}}$：

* 既是 $\mathbf y$ 的正交投影；
* 同时也是**拟合值**。

因此

$$\begin{aligned}
\mathbf e
&=\mathbf y-\hat{\mathbf y}\\
&=(\mathbf I_n-\mathbf H)\mathbf y.
\end{aligned}$$

定义**残差生成矩阵（Residual Maker Matrix）**：

$$\boxed{
\mathbf M=\mathbf I_n-\mathbf H.
}$$

即

$$\boxed{
\mathbf M=
\mathbf I_n-
\mathbf X(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top.
}$$

于是

$$\boxed{\mathbf e=\mathbf M\mathbf y.}$$

我们很容易验证：

$$\mathbf M^\top=\mathbf M,$$

$$\begin{aligned}
\mathbf M^2
&=(\mathbf I-\mathbf H)^2\\
&=\mathbf I-2\mathbf H+\mathbf H^2\\
&=\mathbf I-\mathbf H\\
&=\mathbf M.
\end{aligned}$$

因此，$\mathbf M$ **同样是一个正交投影矩阵**。

那么，它投影到哪个子空间？

答案是

$$\boxed{
\mathcal C(\mathbf X)^\perp
=\ker(\mathbf X^\top).
}$$

即**设计矩阵列空间的正交补空间**。

#### 两个投影矩阵的关系

我们现在拥有了一对互补的正交投影矩阵。

| 性质 | 帽子矩阵 $\mathbf H$ | 残差矩阵 $\mathbf M$ |
|---|---|---|
| 表达式 | $\mathbf X(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top$ | $\mathbf I-\mathbf H$ |
| 投影目标 | $\mathcal C(\mathbf X)$ | $\mathcal C(\mathbf X)^\perp$ |
| 投影结果 | $\hat{\mathbf y}$ | $\mathbf e$ |
| 对称性 | $\mathbf H^\top=\mathbf H$ | $\mathbf M^\top=\mathbf M$ |
| 幂等性 | $\mathbf H^2=\mathbf H$ | $\mathbf M^2=\mathbf M$ |
| 秩 | $p+1$ | $n-p-1$ |
| 迹 | $p+1$ | $n-p-1$ |
| 作用于设计矩阵 | $\mathbf H\mathbf X=\mathbf X$ | $\mathbf M\mathbf X=\mathbf 0$ |

此外，还有

$$\boxed{
\mathbf H+\mathbf M=\mathbf I_n,
\qquad
\mathbf H\mathbf M=\mathbf M\mathbf H=\mathbf 0.
}$$

因此，**整个观测空间可以分解为两个彼此正交的子空间**：

$$\boxed{
\mathbb R^n
=\mathcal C(\mathbf X)
\oplus
\mathcal C(\mathbf X)^\perp.
}$$

对应地，任意观测向量都可以唯一分解为

$$\boxed{
\mathbf y=
\underbrace{\mathbf H\mathbf y}_{\hat{\mathbf y}}
+
\underbrace{\mathbf M\mathbf y}_{\mathbf e}.
}$$

并且

$$\hat{\mathbf y}^\top\mathbf e=0.$$

因此根据勾股定理，

$$\boxed{
\|\mathbf y\|^2
=\|\hat{\mathbf y}\|^2+\|\mathbf e\|^2.
}$$

这就是**整个回归分析的几何结构**。

这里还再次出现了**线性代数基本定理**的形式之一——**正交分解定理**。

---

### 2.3 残差的几个直接性质

根据**正规方程**，

$$\mathbf X^\top\mathbf e=\mathbf X^\top(\hat{\mathbf{y}}-\mathbf{X}\hat{\boldsymbol \beta})=\mathbf 0.$$

将其展开：

$$\begin{bmatrix}
1&1&\cdots&1\\
x_{11}&x_{21}&\cdots&x_{n1}\\
\vdots&\vdots&\ddots&\vdots\\
x_{1p}&x_{2p}&\cdots&x_{np}
\end{bmatrix}
\begin{bmatrix}
e_1\\
e_2\\
\vdots\\
e_n
\end{bmatrix}
=\mathbf 0.$$

于是立即得到：

$$\boxed{\sum_{i=1}^ne_i=0,}$$

以及

$$\boxed{
\sum_{i=1}^nx_{ij}e_i=0,
\qquad j=1,\ldots,p.
}$$

第一条性质依赖于设计矩阵中包含截距列。

因为

$$\sum_{i=1}^n(y_i-\hat y_i)=0,$$

所以还有

$$\boxed{\bar y=\overline{\hat y}.}$$

---

### 2.4 残差平方和 SSE

定义**残差平方和（Sum of Squared Errors）**：

$$\begin{aligned}
\operatorname{SSE}
&=\sum_{i=1}^n(y_i-\hat y_i)^2\\
&=\|\mathbf y-\hat{\mathbf y}\|^2\\
&=\mathbf e^\top\mathbf e.
\end{aligned}$$

由于

$$\mathbf e=\mathbf M\mathbf y,$$

因此

$$\begin{aligned}
\operatorname{SSE}
&=(\mathbf M\mathbf y)^\top(\mathbf M\mathbf y)\\
&=\mathbf y^\top\mathbf M^\top\mathbf M\mathbf y\\
&=\mathbf y^\top\mathbf M^2\mathbf y\\
&=\mathbf y^\top\mathbf M\mathbf y.
\end{aligned}$$

这里连续使用了投影矩阵的对称性和幂等性。

最终得到

$$\boxed{
\operatorname{SSE}
=
\mathbf y^\top
\left[\mathbf I_n-\mathbf X(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\right]
\mathbf y.
}$$

---

### 2.5 误差方差的最小二乘估计

这是不引入其余假设前的最后一个重要问题。

误差方差的最小二乘估计：

$$\boxed{
\hat\sigma^2=\frac{\operatorname{SSE}}{n-p-1}.
}$$

为什么分母既不是 $n$，也不是之前样本方差中经常出现的 $n-1$，而是 $n-p-1$？

我们分别从概率统计和几何两个方面理解。

#### (1) 首先建立残差与真实误差的关系

根据模型

$$\mathbf y=\mathbf X\boldsymbol\beta+\boldsymbol\varepsilon.$$

在两侧左乘残差投影矩阵：

$$\mathbf M\mathbf y (\text{also: }\mathbf e)=\mathbf M\mathbf X\boldsymbol\beta+\mathbf M\boldsymbol\varepsilon.$$

由于

$$\mathbf M\mathbf X=\mathbf 0,$$

所以

$$\boxed{\mathbf e=\mathbf M\boldsymbol\varepsilon.}$$

这条公式非常重要。

它说明**样本残差是将真实误差向量正交投影到设计矩阵列空间的正交补空间**之后得到的结果。

又因为：

$$\hat{\mathbf y}
=\mathbf H\mathbf y=\mathbf {H}(\mathbf{X}{\boldsymbol \beta} + {\boldsymbol \varepsilon})=\mathbf X\boldsymbol\beta+\mathbf H\boldsymbol\varepsilon \Rightarrow \mathbf H\boldsymbol\varepsilon = \hat{\mathbf y}-\mathbf X\boldsymbol\beta$$

因此，真实随机误差实际上被分成了两个部分：

$$\boxed{\boldsymbol\varepsilon = \mathbf{y} - \mathbf{X}{\boldsymbol \beta}=\underbrace{(\mathbf{y}-\hat{\mathbf{y}})}_{\mathbf{e=\mathbf{M}{\boldsymbol \varepsilon}}}+\underbrace{(\hat{\mathbf y}-\mathbf X\boldsymbol\beta)}_{\mathbf H\boldsymbol\varepsilon}}$$

其中**一部分随机波动被回归模型拟合进去**，剩余的部分才体现在残差中。

这也解释了为什么直接使用

$$\frac1n\sum_{i=1}^ne_i^2$$

通常会低估真实误差方差。

### (2) 严格证明无偏性

由前面的结论，

$$\begin{aligned}
\operatorname{SSE}
&=\mathbf e^\top\mathbf e\\
&=(\mathbf{M}{\boldsymbol \varepsilon})^\top(\mathbf{M}{\boldsymbol \varepsilon})\\
&={\boldsymbol \varepsilon}^\top\mathbf{M}^\top\mathbf{M}{\boldsymbol \varepsilon}\\
&={\boldsymbol \varepsilon}^\top\mathbf{M}{\boldsymbol \varepsilon}.
\end{aligned}$$

为了求其期望，我们使用一个简单的矩阵恒等式。

对于标量二次型，

$$\mathbf u^\top\mathbf A\mathbf u
=\operatorname{tr}(\mathbf u^\top\mathbf A\mathbf u)
=\operatorname{tr}(\mathbf A\mathbf u\mathbf u^\top).$$

因此，

$$\begin{aligned}
E[\operatorname{SSE}]
&=E[\boldsymbol\varepsilon^\top
\mathbf M\boldsymbol\varepsilon]\\
&=E[\operatorname{tr}
(\mathbf M\boldsymbol\varepsilon\boldsymbol\varepsilon^\top)]\\
&=\operatorname{tr}
\left(\mathbf M E[\boldsymbol\varepsilon
\boldsymbol\varepsilon^\top]\right).
\end{aligned}$$

由于

$$E[\boldsymbol\varepsilon]=\mathbf 0,$$

所以

$$\begin{aligned}E[\boldsymbol\varepsilon\boldsymbol\varepsilon^\top]
&=E\left[\begin{bmatrix}
\varepsilon_1^2 & \varepsilon_1\varepsilon_2 & \cdots & \varepsilon_1\varepsilon_n\\
\varepsilon_2\varepsilon_1 & \varepsilon_2^2 & \cdots & \varepsilon_2\varepsilon_n\\
\vdots & \vdots & \ddots & \vdots\\
\varepsilon_n\varepsilon_1 & \varepsilon_n\varepsilon_2 & \cdots & \varepsilon_n^2
\end{bmatrix}\right] \\
& = \begin{bmatrix}E[\varepsilon_1^2] & E[\varepsilon_1\varepsilon_2] & \cdots & E[\varepsilon_1\varepsilon_n]\\
E[\varepsilon_2\varepsilon_1] & E[\varepsilon_2^2] & \cdots & E[\varepsilon_2\varepsilon_n]\\
\vdots & \vdots & \ddots & \vdots\\
E[\varepsilon_n\varepsilon_1] & E[\varepsilon_n\varepsilon_2] & \cdots & E[\varepsilon_n^2]
\end{bmatrix} \\
&=\operatorname{Var}(\boldsymbol\varepsilon)\\
&=\sigma^2\mathbf I_n\\
\end{aligned}$$

代入得到

$$\begin{aligned}
E[\operatorname{SSE}]
&=\operatorname{tr}(\mathbf M\sigma^2\mathbf I_n)\\
&=\sigma^2\operatorname{tr}(\mathbf M)\\
&=\sigma^2\operatorname{tr}(\mathbf I_n-\mathbf H)\\
&=\sigma^2(n-p-1).
\end{aligned}$$

因此，当 $n>p+1$ 时，

$$\boxed{
E\left[\frac{\operatorname{SSE}}{n-p-1}\right]
=\sigma^2.
}$$

所以

$$\boxed{
\hat\sigma^2=\frac{\operatorname{SSE}}{n-p-1}
}$$

是 $\sigma^2$ 的**无偏估计量**。

整个过程再次没有使用正态分布假设。

### (3) 从自由度角度理解

回顾观测空间的正交分解：

$$\mathbb R^n
=\mathcal C(\mathbf X)\oplus
\mathcal C(\mathbf X)^\perp.$$

对应的维数关系为

$$\boxed{
n=(p+1)+(n-p-1).
}$$

| 空间 | 维度 | 对应的向量 |
|---|---:|---|
| 整个观测空间 | $n$ | $\mathbf y$ |
| 回归拟合空间 | $p+1$ | $\hat{\mathbf y}$ |
| 残差空间 | $n-p-1$ | $\mathbf e$ |

虽然残差向量有 $n$ 个分量，但是这些分量需要满足**正规方程**：

$$\mathbf{X}^\top\mathbf{e}=\mathbf{0}.$$

给出的 $p+1$ 个独立线性约束：

$$\begin{cases}
\sum e_i=0,\\
\sum x_{i1}e_i=0,\\
\qquad\vdots\\
\sum x_{ip}e_i=0.
\end{cases}$$

因此，它实际上只有

$$\boxed{n-p-1}$$

个自由度（Degrees of Freedom）。

这就是误差方差估计量分母的几何解释。

## III. 一个完整的数值案例

最后，我们通过一个非常简单的案例，将之前讨论的矩阵和向量全部计算一遍。

假设有**两个预测变量和四个样本**：

| 样本 $i$ | $x_{i1}$ | $x_{i2}$ | $y_i$ |
|---|---:|---:|---:|
| 1 | -1 | -1 | 6 |
| 2 | -1 | 1 | 10 |
| 3 | 1 | -1 | 8 |
| 4 | 1 | 1 | 16 |

因此

$$n=4,\qquad p=2.$$

##### Step 1：构建设计矩阵与响应向量

$$\mathbf X=
\begin{bmatrix}
1&-1&-1\\
1&-1&1\\
1&1&-1\\
1&1&1
\end{bmatrix},
\qquad
\mathbf y=
\begin{bmatrix}
6\\10\\8\\16
\end{bmatrix}.$$

注意，设计矩阵的三列恰好两两正交，这是我为了简化计算特意选择的数据。

##### Step 2：求解回归系数

计算得到

$$\mathbf X^\top\mathbf X=
\begin{bmatrix}
4&0&0\\
0&4&0\\
0&0&4
\end{bmatrix}
=4\mathbf I_3.$$

因此：

$$(\mathbf X^\top\mathbf X)^{-1}=
\frac{1}{4}\mathbf I_3.$$

同时

$$\mathbf X^\top\mathbf y=
\begin{bmatrix}
40\\8\\12
\end{bmatrix}.$$

因此回归系数向量的估计值：

$$\hat{\boldsymbol\beta}
=
(\mathbf X^\top\mathbf X)^{-1}\mathbf{X}^\top\mathbf y
=\frac14
\begin{bmatrix}
40\\8\\12
\end{bmatrix}
=
\begin{bmatrix}
10\\2\\3
\end{bmatrix}.$$

回归方程为

$$\boxed{\hat r(x_1,x_2)=10+2x_1+3x_2.}$$

##### Step 3：计算帽子矩阵

$$\begin{aligned}
\mathbf H
&=\mathbf X(\mathbf X^\top\mathbf X)^{-1}\mathbf X^\top\\
&=\frac14\mathbf X\mathbf X^\top\\
&=\frac14
\begin{bmatrix}
3&1&1&-1\\
1&3&-1&1\\
1&-1&3&1\\
-1&1&1&3
\end{bmatrix}.
\end{aligned}$$

可以验证：

$$\mathbf H^\top=\mathbf H,\qquad
\mathbf H^2=\mathbf H,$$

并且

$$\operatorname{tr}(\mathbf H)=3=p+1.$$

##### Step 4：计算拟合向量

$$\hat{\mathbf y}
=\mathbf H\mathbf y
=\mathbf X\hat{\boldsymbol\beta}
=
\begin{bmatrix}
5\\11\\9\\15
\end{bmatrix}.$$

##### Step 5：计算残差向量

$$\mathbf e
=\mathbf y-\hat{\mathbf y}
=\begin{bmatrix}
6\\10\\8\\16
\end{bmatrix} - 
\begin{bmatrix}
5\\11\\9\\15
\end{bmatrix}=
\begin{bmatrix}
1\\-1\\-1\\1
\end{bmatrix}.$$

验证正交性：

$$\begin{aligned}
\mathbf X^\top\mathbf e
&=
\begin{bmatrix}
1&1&1&1\\
-1&-1&1&1\\
-1&1&-1&1
\end{bmatrix}
\begin{bmatrix}
1\\-1\\-1\\1
\end{bmatrix}\\
&=\begin{bmatrix}0\\0\\0\end{bmatrix}.
\end{aligned}$$

因此，残差向量确实垂直于设计矩阵的全部列向量。

##### Step 6：计算残差平方和与误差方差估计

$$\operatorname{SSE}
=1^2+(-1)^2+(-1)^2+1^2
=4.$$

因此

$$\boxed{
\hat\sigma^2=\frac4{4-2-1}=4.
}$$


---

## IV. Summary

```mermaid
flowchart TD
    A["多元线性回归模型<br/>y = Xβ + ε"] --> B["最小二乘优化"]
    B --> C["投影到 X 的列空间"]
    C --> D["正交条件<br/>Xᵀe = 0"]
    D --> E["正规方程<br/>XᵀXβ̂ = Xᵀy"]
    E --> F["回归系数估计 β̂"]
    F --> G["帽子矩阵 H"]
    G --> H["拟合向量 ŷ = Hy"]
    G --> I["残差矩阵 M = I − H"]
    I --> J["残差 e = My"]
    J --> K["残差平方和 SSE"]
    K --> L["误差方差无偏估计"]
    I --> M["残差自由度 n − p − 1"]
    M --> L
```



##### 模型

$$\begin{gathered}
\mathbf y=\mathbf X\boldsymbol\beta+\boldsymbol\varepsilon,\\
E[\boldsymbol\varepsilon]=\mathbf 0,\qquad
\operatorname{Var}(\boldsymbol\varepsilon)=\sigma^2\mathbf I_n.
\end{gathered}$$

##### 正规方程

$$\begin{aligned}
\mathbf{X}^\top(\mathbf{y}-\mathbf{X}{\hat{\boldsymbol \beta}})&=\mathbf 0 \\
\mathbf{X}^\top \mathbf{e} &=\mathbf 0.
\end{aligned}$$

##### 最小二乘估计

$$\hat{\boldsymbol\beta}
=(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\mathbf y.$$

##### 正交投影矩阵与残差投影矩阵

$$\begin{aligned}
\mathbf H&=\mathbf X(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top,\\
\mathbf M&=\mathbf I_n-\mathbf H.
\end{aligned}$$

##### 拟合值与残差

$$\begin{aligned}
\hat{\mathbf y}&=\mathbf H\mathbf y,\\
\mathbf e&=\mathbf M\mathbf y,\\
\mathbf X^\top\mathbf e&=\mathbf 0.
\end{aligned}$$

##### 残差平方和与误差方差估计

$$\begin{aligned}
\mathrm{SSE}&=\mathbf y^\top\mathbf M\mathbf y,\\
\hat\sigma^2&=\frac{\mathrm{SSE}}{n-p-1}.
\end{aligned}$$


最后，还有一个非常漂亮的数学联系。

在一元线性回归模型中我们接触过**正交分解定理**形式：

$$E[(Y-f(X))^2]
=
E[(Y-E[Y\mid X])^2]
+E[(E[Y\mid X]-f(X))^2].$$

而现在我们证明了：

$$\|\mathbf y-\mathbf X\mathbf b\|^2
=
\|\mathbf y-\hat{\mathbf y}\|^2
+\|\hat{\mathbf y}-\mathbf X\mathbf b\|^2.$$

这两个公式的**结构完全相同**。

这是因为它们在数学上都来自**正交投影与勾股定理**。

| | 条件期望理论 | 样本最小二乘回归 |
|---|---|---|
| 所在空间 | 二阶可积随机变量空间 $L^2$ | 欧氏空间 $\mathbb R^n$ |
| 内积 | $E[UV]$ | $\mathbf u^\top\mathbf v$ |
| 被投影对象 | $Y$ | $\mathbf y$ |
| 目标子空间 | 所有二阶可积的 $X$ 的可测函数 | $\mathcal C(\mathbf X)$ |
| 正交投影 | $E[Y\mid X]$ | $\mathbf H\mathbf y$ |
| 正交剩余部分 | $Y-E[Y\mid X]$ | $\mathbf y-\hat{\mathbf y}$ |
| 正交条件 | $E[(Y-E[Y\mid X])g(X)]=0$ | $\mathbf X^\top\mathbf e=0$ |