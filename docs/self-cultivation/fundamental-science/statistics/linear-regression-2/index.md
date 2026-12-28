# 多元线性回归模型

## I. 从一元线性回归拓广到多元线性回归 

### 1.1 多元线性回归模型

回顾一元线性回归模型：

$$Y=\beta_0+\beta_1X+\varepsilon.$$

其中假设

$$E[\varepsilon\mid X]=0,$$

从而有

$$E[Y\mid X]=\beta_0+\beta_1X.$$

现在，假设我们**能够获得更多关于 $Y$ 的信息**，即**有 $p$ 个预测变量**：

$$X_1,X_2,\ldots,X_p.$$

记**随机向量** $\mathbf x=(X_1,X_2,\ldots,X_p)^\top.$

在**平方损失（L2 损失）预测理论**下，$\min_f E[(Y-f(\mathbf x))^2]$ 的最优预测函数为：

$$f^*(\mathbf x)=E[Y\mid\mathbf x].$$

进一步，我们引入线性模型假设：

$$\boxed{
E[Y\mid X_1,\ldots,X_p]
=\beta_0+\beta_1X_1+\cdots+\beta_pX_p.
}$$

于是得到**多元线性回归模型（Multiple Linear Regression）**：

$$\boxed{
Y=\beta_0+\beta_1X_1+\cdots+\beta_pX_p+\varepsilon.
}$$

其中

$$\textcolor{red}{E[\varepsilon\mid X_1,\ldots,X_p]=0.}$$

与一元线性回归相比，核心思想没有发生任何变化，只是将标量预测变量拓广成了向量。

需要注意，这里的「多元」指的是**具有多个预测变量**，**响应变量 $Y$ 依然是一个标量**。

### 1.2 一个具体案例

假设我们希望研究某款数字芯片的功耗与工作状态之间的统计关系。

考虑以下三个预测变量：

- $X_1$：工作频率；
- $X_2$：平均信号翻转率；
- $X_3$：芯片温度。

响应变量为：

- $Y$：芯片总功耗。

我们可以尝试在一定工作范围内建立一个线性近似模型：

$$Y=\beta_0+\beta_1X_1+\beta_2X_2+\beta_3X_3+\varepsilon.$$

那么：

$$E[Y\mid X_1,X_2,X_3]
=\beta_0+\beta_1X_1+\beta_2X_2+\beta_3X_3.$$

此时，$\beta_1$ 的含义为：

在**其余两个预测变量保持不变的情况下，工作频率每增加一个单位，模型所描述的平均功耗改变 $\beta_1$ 个单位**。

数学上，

$$\frac{\partial E[Y\mid\mathbf x]}{\partial X_j}
=\beta_j.$$

这体现了多元回归的重要价值，即描述控制其他变量之后，某个预测变量与响应变量之间的条件关联。

### 1.3 多元线性回归的样本形式

现在，我们获得了 $n$ 组观测数据：

$$(y_i,\mathbf x_i),\qquad i=1,\ldots,n.$$

其中

$$\mathbf x_i=
\begin{bmatrix}
x_{i1}\\
x_{i2}\\
\vdots\\
x_{ip}
\end{bmatrix}
\in\mathbb R^p.$$

于是，对于第 $i$ 个观测，有

$$y_i=\beta_0+\beta_1x_{i1}+\cdots+\beta_px_{ip}
+\varepsilon_i.$$

这里的下标：

| 符号 | 含义 |
|---|---|
| $n$ | 样本数量 |
| $p$ | 预测变量数量，不含截距 |
| $i$ | **第 $i$ 个样本** |
| $j$ | **第 $j$ 个预测变量** |
| $x_{ij}$ | **第 $i$ 个样本的第 $j$ 个预测变量的取值** |
| $y_i$ | 第 $i$ 个样本的响应值 |
| $\varepsilon_i$ | 第 $i$ 个样本的**随机误差** |
| $\beta_0$ | 截距 |
| $\beta_j$ | 第 $j$ 个预测变量的回归系数 |

例如，有 100 组芯片功耗测量数据，每组数据包含 3 个预测变量，那么 $n=100, p=3$，需要估计的回归系数共有 $p+1=4$ 个。

### 1.4 关于误差项的模型假设

我们进一步假设：

$$\varepsilon_1,\ldots,\varepsilon_n
\overset{\mathrm{i.i.d.}}{\sim}
\text{某个分布且} E[\varepsilon_i]=0, \text{ }
\operatorname{Var}(\varepsilon_i)=\sigma^2.$$

这里实际上包含了几个不同的假设。

| 假设 | 数学表达式 | 含义 |
|---|---|---|
| 零均值 | $E[\varepsilon_i]=0$ | 误差没有系统性的均值偏移 |
| 同方差性 | $\operatorname{Var}(\varepsilon_i)=\sigma^2$ | 各样本误差的方差相同 |
| 独立性 | $\varepsilon_i\perp\!\!\!\perp\varepsilon_j,\ i\ne j$，且联合独立 | 不同样本的误差相互独立 |
| 同分布 | $F_{\varepsilon_i}=F_{\varepsilon_j}$ | 各样本误差具有相同的概率分布 |

!!! Attention "固定设计与随机设计"

    我们之前讨论一元线性回归时，将 $(X,Y)$ 看成随机向量，进行 i.i.d. 抽样。

    而这份本章节写法更接近经典线性回归中的**固定设计**框架，即将已经获得的 $x_{ij}$ 视为给定的常数。

    两种框架可以这样理解：

    | | 固定设计 | 随机设计 |
    |---|---|---|
    | **自变量** | **给定的常数** | **随机变量** |
    | 随机性来源 | 随机误差 | 自变量与随机误差 |
    | 零均值条件 | $E[\boldsymbol\varepsilon]=0$ | $E[\boldsymbol\varepsilon\mid\mathbf X]=0$ |
    | 同方差、不相关条件 | $\operatorname{Var}(\boldsymbol\varepsilon)=\sigma^2I$ | $\operatorname{Var}(\boldsymbol\varepsilon\mid\mathbf X)=\sigma^2I$ |

    下文我们默认采用固定设计的表述。随机设计下，相应的期望和方差可以理解为给定 $\mathbf X$ 后的条件期望和条件方差。

---

## II. 多元线性回归模型的矩阵形式

### 2.1 展开各样本方程

根据 [1.1节](#11-多元线性回归模型) 的模型，我们有

$$\begin{cases}
y_1=\beta_0+\beta_1x_{11}+\cdots+\beta_px_{1p}+\varepsilon_1,\\
y_2=\beta_0+\beta_1x_{21}+\cdots+\beta_px_{2p}+\varepsilon_2,\\
\qquad\vdots\\
y_n=\beta_0+\beta_1x_{n1}+\cdots+\beta_px_{np}+\varepsilon_n.
\end{cases}$$

显然，这组方程可以写成矩阵形式：

$$\underbrace{
\begin{bmatrix}
y_1\\
y_2\\
\vdots\\
y_n
\end{bmatrix}}_{\mathbf y}
=
\underbrace{
\begin{bmatrix}
1&x_{11}&x_{12}&\cdots&x_{1p}\\
1&x_{21}&x_{22}&\cdots&x_{2p}\\
\vdots&\vdots&\vdots&\ddots&\vdots\\
1&x_{n1}&x_{n2}&\cdots&x_{np}
\end{bmatrix}}_{\mathbf X}
\underbrace{
\begin{bmatrix}
\beta_0\\
\beta_1\\
\vdots\\
\beta_p
\end{bmatrix}}_{\boldsymbol\beta}
+
\underbrace{
\begin{bmatrix}
\varepsilon_1\\
\varepsilon_2\\
\vdots\\
\varepsilon_n
\end{bmatrix}}_{\boldsymbol\varepsilon}.$$

即

$$\boxed{
\mathbf y=\mathbf X\boldsymbol\beta+\boldsymbol\varepsilon.
}$$

这就是整个多元线性回归理论最基本的矩阵方程。

### 2.2 各个矩阵与向量的含义

| 数学对象 | 名称 | 维度 | 含义 | 是否已知 |
|---|---|---|---|---|
| $\mathbf X$ | **设计矩阵（Design Matrix）** | $n\times(p+1)$ | 全部样本的预测变量与截距列 | **已知** |
| $\mathbf y$ | **响应向量（Response Vector）** | $n\times1$ | 全部样本的响应值 | **观测后已知** |
| $\boldsymbol\beta$ | 回归系数向量 | $(p+1)\times1$ | **总体真实回归系数** | 未知 |
| $\boldsymbol\varepsilon$ | 随机误差向量 | $n\times1$ | 全部样本的**真实随机误差** | 未知 |
| $\mathbf X\boldsymbol\beta$ | **均值向量** | $n\times1$ | 各样本**响应变量的理论均值** | 未知 |
| $\sigma^2$ | 误差方差 | 标量 | 随机误差的波动程度 | 未知 |

下面重点理解设计矩阵 $\mathbf X$。

#### 从行的角度理解

设计矩阵的第 $i$ 行为： $\begin{bmatrix}1&x_{i1}&x_{i2}&\cdots&x_{ip}\end{bmatrix}.$

它表示**第 $i$ 个样本的全部输入信息**。

与参数向量相乘，就得到该样本的**理论均值**：

$$\begin{bmatrix}
1&x_{i1}&\cdots&x_{ip}
\end{bmatrix}
\boldsymbol\beta
=
\beta_0+\sum_{j=1}^p\beta_jx_{ij}.$$

因此，每一行对应一个样本。

#### 从列的角度理解

将设计矩阵拆分为列向量：

$$\mathbf X=
\begin{bmatrix}
\mathbf 1&\mathbf c_1&\cdots&\mathbf c_p
\end{bmatrix},$$

其中

$$\mathbf 1=
\begin{bmatrix}
1\\1\\\vdots\\1
\end{bmatrix},
\qquad
\mathbf c_j=
\begin{bmatrix}
x_{1j}\\x_{2j}\\\vdots\\x_{nj}
\end{bmatrix}.$$

那么 $\mathbf c_j$ 就是**第 $j$ 个预测变量的全部样本取值**。

于是

$$\boxed{
\mathbf X\boldsymbol\beta
=\beta_0\mathbf 1+
\beta_1\mathbf c_1+\cdots+
\beta_p\mathbf c_p.
}$$

这说明，$\mathbf X\boldsymbol\beta$ 是设计矩阵所有列向量的一个线性组合，并且系数就是**真实回归系数** $\begin{bmatrix} \beta_0 & \beta_1 & \cdots & \beta_p\end{bmatrix}^{T}$。

**这一点是理解后面正交投影的关键。**

### 2.3 随机误差的矩阵形式

多元线性回归模型：

$$\mathbf{y}=\mathbf{X\beta}+\boldsymbol\varepsilon$$

中，我们沿用第 [1.4 节中的误差项假设](#14-关于误差项的模型假设) 可以得到：

$$\boxed{
E[\boldsymbol\varepsilon]=\mathbf 0,
\qquad
\operatorname{Var}(\boldsymbol\varepsilon)=\sigma^2\mathbf I_n.
}$$

第一项容易理解：

$$E[\boldsymbol\varepsilon]=
\begin{bmatrix}
E[\varepsilon_1]\\
\vdots\\
E[\varepsilon_n]
\end{bmatrix}
=\mathbf 0.$$

第二项中的 $\operatorname{Var}$ 表示随机向量的协方差矩阵：

$$\operatorname{Var}(\boldsymbol\varepsilon)
=
\begin{bmatrix}
\operatorname{Var}(\varepsilon_1)&\cdots&
\operatorname{Cov}(\varepsilon_1,\varepsilon_n)\\
\vdots&\ddots&\vdots\\
\operatorname{Cov}(\varepsilon_n,\varepsilon_1)&\cdots&
\operatorname{Var}(\varepsilon_n)
\end{bmatrix}.$$

由于各个误差项**独立同分布且方差相同**，因此

$$\operatorname{Var}(\boldsymbol\varepsilon)
=
\begin{bmatrix}
\sigma^2&0&\cdots&0\\
0&\sigma^2&\cdots&0\\
\vdots&\vdots&\ddots&\vdots\\
0&0&\cdots&\sigma^2
\end{bmatrix}
=\sigma^2\mathbf I_n.$$

由模型方程还可以立即得到：

$$\boxed{
\begin{aligned}
E[\mathbf y]&=\mathbf X\boldsymbol\beta,\\
\operatorname{Var}(\mathbf y)&=\sigma^2\mathbf I_n.
\end{aligned}
}$$

---

## III. 最小二乘问题的几何本质

在正式推导回归系数向量 $\boldsymbol\beta$ 的估计量之前，我们先暂停统计学的讨论，回到线性代数。

我们已经建立了模型：

$$\mathbf y=\mathbf X\boldsymbol\beta+
\boldsymbol\varepsilon.$$

现在，$\mathbf X,\mathbf y$ **作为样本观测值**已知，而回归系数向量 $\boldsymbol\beta$ 未知。我们希望寻找一个回归系数向量 $\mathbf b$，使得 $\mathbf X\mathbf b$ 尽可能接近观测向量 $\mathbf y$。

采用平方误差衡量距离，即

$$\boxed{
\hat{\boldsymbol\beta}
=\arg\min_{\mathbf b\in\mathbb R^{p+1}}
\|\mathbf y-\mathbf X\mathbf b\|_2^2.
}$$

其中 $\| \cdot \|_2$ 代表向量的 **L2 范数**，对应**欧几里得距离**：

$$\begin{aligned}
\|\mathbf y-\mathbf X\mathbf b\|_2^2
&=(\mathbf y-\mathbf X\mathbf b)^\top
(\mathbf y-\mathbf X\mathbf b)\\
&=\sum_{i=1}^n
\left(y_i-b_0-\sum_{j=1}^pb_jx_{ij}\right)^2.
\end{aligned}$$

这就是**一元最小二乘法的直接拓广**。

> 回顾一元最小二乘法，我们讨论的最优化问题是：
>
> $$(\hat{\beta_0}, \hat{\beta_1})=\arg\min_{b_0, b_1}\frac{1}{n}\sum_{i=1}^{n}(y_{i}-b0-b_{1}x_{i})^2=\arg\min_{b_0, b_1}\sum_{i=1}^{n}(y_{i}-b0-b_{1}x_{i})^2$$

现在我们从几何角度重新审视这个问题。

由于

$$\mathbf y\in\mathbb R^n,$$

并且

$$\mathbf X\mathbf b\in\mathbb R^n,$$

因此，我们正在一个 **$n$ 维欧氏空间中研究两个向量之间的距离**。再次注意，这里的 $n$ 代表**样本数量**。

但是，$\mathbf X\mathbf b$ **并不一定能够任意取遍**整个 $\mathbb R^n$。

因为我们只有 $p+1$ 个 $n$ 维列向量构成的向量组：

$$\mathbf X\mathbf b=
b_0\mathbf 1+b_1\mathbf c_1+\cdots+b_p\mathbf c_p.$$

它所能够取到的所有向量构成的集合恰好是：

$$\boxed{
\mathcal C(\mathbf X)
=\{\mathbf X\mathbf b:\mathbf b\in\mathbb R^{p+1}\}
=\operatorname{span}\{\mathbf 1,\mathbf c_1,\ldots,\mathbf c_p\}.
}$$

这个集合称为矩阵 $\mathbf X$ 的**列空间（Column Space）**。

如果 $\mathbf X$ **列满秩**，那么

$$\dim\mathcal C(\mathbf X)=p+1.$$

在通常的回归问题中，

$$n\gg p+1.$$

例如，100 个样本、3 个预测变量：观测向量 $\mathbf y$ 位于 100 维空间（$n=100$），而所有可能的预测向量位于其中一个 4 维子空间（$p+1=4$）。

那么原来的最优化问题就可以等价地写成

$$\boxed{
\hat{\mathbf y}
=\arg\min_{\mathbf z\in\mathcal C(\mathbf X)}
\|\mathbf y-\mathbf z\|_2^2.
}$$

其中 $\mathbf z$ 是 $\mathbf{X}$ 的列空间 $\mathcal{C}(\mathbf{X})$ 中的一个向量。

这个问题的几何含义是什么？

给定一个 **$n$ 维欧式空间**中的向量 $\mathbf y$，以及一个**线性子空间** $\mathcal C(\mathbf X)$，在这个子空间中寻找**距离 $\mathbf y$ 最近**的向量。

这就是正交投影问题。如何理解？

- 如果我们给定一个 $n$ 维空间 $V$ 中的向量 $\mathbf y$，在这个 $n$ 维空间中寻找距离这个向量最近的向量 $\mathbf z$，那么这个向量 $\mathbf z$ 就是 $\mathbf y$ 本身。
- 但是，如果我们限制 $\mathbf z$ 必须位于一个 **$V$ 的低维子空间** 中，那么可以想象，如果我们把 $\mathbf y$ 正交投影到这个子空间上，那么 $\mathbf{y}$ 与这个投影之间的“距离”就是最小的，例如下图：

![正交投影距离最小示意](assets/orthogonal-projection-min-distance.svg)

---

## IV. 深入理解投影

### 4.1 从投影到一维空间开始

我们从最简单的情形开始。

给定一个非零向量 $\mathbf a\in\mathbb R^n$，它张成一个一维子空间

$$V=\operatorname{span}\{\mathbf a\}.$$

现在希望将向量 $\mathbf y$ 正交投影到 $V$ 上。

由于投影向量 $\hat{\mathbf{y}}$ 属于 $V$，所以一定存在某个实数 $c$，使得

$$\hat{\mathbf y}=c\mathbf a.$$

根据**正交投影的几何定义**，**原向量与投影向量之间的差应当垂直于这条直线**：

$$\mathbf y-\hat{\mathbf y}\perp\mathbf a.$$

因此等价于一定存在一个实数 $c$ 使得：

$$\mathbf a^\top(\mathbf y-c\mathbf a)=0.$$

整理得到 $c$ 的表达式：

$$c=\frac{\mathbf a^\top\mathbf y}
{\mathbf a^\top\mathbf a}.$$

所以投影向量为

$$\boxed{
\hat{\mathbf y}
=\frac{\mathbf a^\top\mathbf y}
{\mathbf a^\top\mathbf a}\mathbf a.
}$$

这是线性代数课程中学过的的向量投影公式。

> 我们**更直白一点**，在初等数学中，这个公式其实就是：
>
> $$\hat{\mathbf{y}}=\frac{\vec{a}\cdot \vec{y}}{|a|^2}\vec{a}$$

现在我们将它重新组织一下：

$$\begin{aligned}
\hat{\mathbf y}
&=\frac{1}{\mathbf a^\top\mathbf a}(\mathbf a^\top\mathbf y)\mathbf a\\
&=\mathbf a
\frac{1}{\mathbf a^\top\mathbf a}
\mathbf a^\top\mathbf y\\
&=\underbrace{
\mathbf a(\mathbf a^\top\mathbf a)^{-1}
\mathbf a^\top
}_{\mathbf P}
\mathbf y.
\end{aligned}$$

定义

$$\boxed{
\mathbf P=
\mathbf a(\mathbf a^\top\mathbf a)^{-1}
\mathbf a^\top.
}$$

那么

$$\boxed{\hat{\mathbf y}=\mathbf P\mathbf y.}$$

这个 $\mathbf P$ 就是将任意向量正交投影到 $\operatorname{span}\{\mathbf a\}$ 上的**正交投影矩阵（Orthogonal Projection Matrix）**。

注意维度：

$$\underbrace{\mathbf a}_{n\times1}
\underbrace{(\mathbf a^\top\mathbf a)^{-1}}_{1\times1}
\underbrace{\mathbf a^\top}_{1\times n}
=
\underbrace{\mathbf P}_{n\times n}.$$

也就是说，目前的 $(\mathbf a^\top\mathbf a)^{-1}$ 还只是一个标量倒数，后面它会有更一般的形式。

投影矩阵本身只取决于目标子空间，与被投影的向量 $\mathbf y$ 无关。

---

### 4.2 将一个向量投影到一般线性子空间

现在将上述结论推广。

假设有 $k$ 个**线性无关**的 **$n$ 维向量**：

$$\mathbf a_1,\mathbf a_2,\ldots,\mathbf a_k
\in\mathbb R^n.$$

它们张成一个 $k$ 维线性子空间：

$$V=\operatorname{span}\{\mathbf a_1,\ldots,\mathbf a_k\}.$$

记 $n\times k$ **矩阵**：

$$\mathbf A=
\begin{pmatrix}
\mathbf a_1&\cdots&\mathbf a_k
\end{pmatrix}.$$

那么必然有 $\mathbf{A}$ **列满秩**，并且可以写为：

$$V=\mathcal C(\mathbf A).$$

我们希望将 $\mathbf y$ 正交投影到 $V$ 上。

由于投影向量属于 $V$，必然可以表示成

$$\boxed{\hat{\mathbf y}
=c_1\mathbf a_1+\cdots+c_k\mathbf a_k
=\mathbf A\mathbf c.}$$

其中：

$$c=\begin{bmatrix}
c_1\\
\vdots\\
c_k
\end{bmatrix}.$$

根据正交投影的定义，

$$\mathbf y-\mathbf A\mathbf c\perp V.$$

一个向量**垂直于整个子空间**，**等价于**它**垂直于该子空间的每一个基向量**。

因此

$$\begin{cases}
(\mathbf y-\mathbf A\mathbf c) \perp \mathbf{a}_1 \\
(\mathbf y-\mathbf A\mathbf c)\perp \mathbf{a}_2,\\
\qquad\vdots\\
(\mathbf y-\mathbf A\mathbf c)\perp \mathbf{a}_k.
\end{cases}$$

也就是：

$$\begin{cases}
\mathbf a_1^\top(\mathbf y-\mathbf A\mathbf c)=0,\\
\mathbf a_2^\top(\mathbf y-\mathbf A\mathbf c)=0,\\
\qquad\vdots\\
\mathbf a_k^\top(\mathbf y-\mathbf A\mathbf c)=0.
\end{cases}$$

也就是说：

$$\underbrace{\begin{bmatrix}
\mathbf a_1^\top \\
\mathbf a_2^\top \\
\vdots \\
\mathbf a_k^\top
\end{bmatrix}}_{k\times n}\underbrace{(\mathbf y-\mathbf A\mathbf c)}_{n\times 1}=\mathbf 0.$$

将其写成矩阵形式：

$$\boxed{
\mathbf A^\top(\mathbf y-\mathbf A\mathbf c)=\mathbf 0.
}$$

整理得到

$$\mathbf A^\top\mathbf A\mathbf c
=\mathbf A^\top\mathbf y.$$

由于 $\mathbf A$ **列满秩**，$\mathbf A^\top\mathbf A$ **可逆**，所以

$$\boxed{
\mathbf c=(\mathbf A^\top\mathbf A)^{-1}
\mathbf A^\top\mathbf y.
}$$

代回得到

$$\boxed{
\hat{\mathbf y}
=\mathbf A(\mathbf A^\top\mathbf A)^{-1}
\mathbf A^\top\mathbf y.
}$$

于是，一般线性子空间上的正交投影矩阵为

$$\boxed{
\mathbf P_V=
\mathbf A(\mathbf A^\top\mathbf A)^{-1}\mathbf A^\top.
}$$

!!! Summary
    我们再来总结理解一下：

    1. 我们的目标是在 $n$ 维空间的 **$k$ 维线性子空间 $\mathbf{A}$** 中寻找距离  $n$ 维向量 $\mathbf y$ **最近的向量** $\mathbf z$。也即最优化问题：$\hat{\mathbf y}=\arg\min_{\mathbf z\in\mathcal{C}(\mathbf{A})}\|\mathbf y-\mathbf z\|_2^2.$
    2. 这个问题**可以转化为正交投影**，至于为什么可以转化为正交投影，即为什么正交投影向量一定是距离最近的向量，我们将在 [4.3 节](#43-为什么正交投影一定是距离最近的点) 给出严格证明。
    3. 等价于寻找一个系数向量 $\mathbf c$，使得 $\hat{\mathbf y}=\mathbf A\mathbf c$，并且 $\mathbf y-\hat{\mathbf y}$ 与子空间 $\mathcal{C}(\mathbf{A})$ **正交**。
    4. 于是我们得到正交条件：$\mathbf{A}^\top(\mathbf y-\mathbf{Ac})=\mathbf 0$。
    5. 因此我们有：$\mathbf{c}=(\mathbf A^\top\mathbf A)^{-1}\mathbf A^\top\mathbf y$，以及投影矩阵：$\mathbf{P}=\mathbf A(\mathbf A^\top\mathbf A)^{-1}\mathbf A^\top$。

---

### 4.3 为什么正交投影一定是距离最近的点？

这是**连接「最优化」与「正交投影」的关键定理**。

依旧参考这个图：

![正交投影距离最小示意](assets/orthogonal-projection-min-distance.svg)

设

$$\hat{\mathbf y}\in V,
\qquad
\mathbf y-\hat{\mathbf y}\perp V.$$

对于任意其他向量 $\mathbf z\in V$，有

$$\mathbf y-\mathbf z
=(\mathbf y-\hat{\mathbf y})
+(\hat{\mathbf y}-\mathbf z).$$

由于 $V$ 是线性子空间，根据**线性空间的加法封闭性**：

$$\hat{\mathbf y}-\mathbf z\in V.$$

意思就是说，$\hat{\mathbf y}-\mathbf z$ **也在子空间** $V$ 中，那么必然有：

$$(\mathbf y-\hat{\mathbf y})
\perp
(\hat{\mathbf y}-\mathbf z).$$

根据**勾股定理**，

$$\boxed{
\|\mathbf y-\mathbf z\|^2
=
\|\mathbf y-\hat{\mathbf y}\|^2
+\|\hat{\mathbf y}-\mathbf z\|^2.
}$$

因此

$$\|\mathbf y-\mathbf z\|^2
\geq
\|\mathbf y-\hat{\mathbf y}\|^2.$$

且等号当且仅当 $\mathbf z=\hat{\mathbf y}$ 时成立。

证毕。

也就是说，

$$\boxed{
\begin{gathered}
\hat{\mathbf y}
=\arg\min_{\mathbf z\in V}
\|\mathbf y-\mathbf z\|^2\\
\Updownarrow\\
\hat{\mathbf y}\in V,\quad
\mathbf y-\hat{\mathbf y}\perp V.
\end{gathered}
}$$

**最小二乘条件与正交条件是等价的。**

也就是只要我们看到形如：

$$\hat{\mathbf y}=\arg\min_{\mathbf z\in \mathcal{C}(\mathbf{A})}\|\mathbf y-\mathbf z\|^2,$$

这样的问题，马上便能够得到：

$$\hat{\mathbf y}=\mathbf{P} \mathbf y, \mathbf{P}=\mathbf A(\mathbf A^\top\mathbf A)^{-1}\mathbf A^\top$$

这个结论后面会被反复使用。

---

## V. 回归系数的最小二乘估计

现在回到统计学。

### 5.1 直接应用正交投影理论

我们需要求解：

$$\hat{\boldsymbol\beta}
=\arg\min_{\mathbf b}
\|\mathbf y-\mathbf X\mathbf b\|^2.$$

根据刚刚研究的正交投影理论，只需要将

$$\mathbf A\longrightarrow\mathbf X,
\qquad
\mathbf c\longrightarrow\hat{\boldsymbol\beta}.$$

立刻得到这个问题**等价于找到一个 $\hat{\boldsymbol \beta}$ 使得**：

$$\boxed{
\mathbf X^\top
(\mathbf y-\mathbf X\hat{\boldsymbol\beta})
=\mathbf 0.
}$$

整理得

$$\boxed{
\mathbf X^\top\mathbf X
\hat{\boldsymbol\beta}
=\mathbf X^\top\mathbf y.
}$$

这组方程称为**正规方程（Normal Equations）**。

当 $\mathbf X$ **列满秩**时，

$$\boxed{
\hat{\boldsymbol\beta}
=(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\mathbf y.
}$$

这就是多元线性回归系数 $\boldsymbol \beta$ 的最小二乘估计量。

整个推导过程完全不需要求导，也没有使用任何概率分布假设。

!!! Example "如何退化到一元线性回归"
    令 $p=1$，则

    $$\mathbf X=
    \begin{pmatrix}
    1&x_1\\
    1&x_2\\
    \vdots&\vdots\\
    1&x_n
    \end{pmatrix}.$$

    于是

    $$\mathbf X^\top\mathbf X=
    \begin{pmatrix}
    n&\sum x_i\\
    \sum x_i&\sum x_i^2
    \end{pmatrix},$$

    $$\mathbf X^\top\mathbf y=
    \begin{pmatrix}
    \sum y_i\\
    \sum x_iy_i
    \end{pmatrix}.$$

    代入正规方程：

    $$\begin{pmatrix}
    n&\sum x_i\\
    \sum x_i&\sum x_i^2
    \end{pmatrix}
    \begin{pmatrix}
    \hat\beta_0\\
    \hat\beta_1
    \end{pmatrix}
    =
    \begin{pmatrix}
    \sum y_i\\
    \sum x_iy_i
    \end{pmatrix}.$$

    求解立即得到

    $$\begin{aligned}
    \hat\beta_1
    &=\frac{\sum(x_i-\bar x)(y_i-\bar y)}
    {\sum(x_i-\bar x)^2},\\
    \hat\beta_0&=\bar y-\hat\beta_1\bar x.
    \end{aligned}$$

    这就是之前已经推导过的一元回归公式。

---

### 5.2 利用微积分求导

为了与之前学习一元回归时的方法建立联系，我们也可以直接进行矩阵求导。

这里会涉及到一些**矩阵求导理论**。

令

$$\begin{aligned}
Q(\mathbf b)
&=(\mathbf y-\mathbf X\mathbf b)^\top
(\mathbf y-\mathbf X\mathbf b)\\
&=\mathbf y^\top\mathbf y
-2\mathbf b^\top\mathbf X^\top\mathbf y
+\mathbf b^\top\mathbf X^\top\mathbf X\mathbf b.
\end{aligned}$$

求梯度：

$$\nabla_{\mathbf b}Q
=-2\mathbf X^\top\mathbf y
+2\mathbf X^\top\mathbf X\mathbf b.$$

令梯度为零：

$$\mathbf X^\top\mathbf X\mathbf b
=\mathbf X^\top\mathbf y.$$

**再次得到正规方程**。

而 Hessian 矩阵为

$$\nabla^2_{\mathbf b}Q
=2\mathbf X^\top\mathbf X.$$

如果矩阵 $X^\top X$ **正定**，即：

$$\mathbf X^\top\mathbf X\succ0,$$

则目标函数严格凸，因此驻点是唯一的全局最小值点。

!!! Attention "列满秩"

    上述两种推导中都存在一项重要的**必要条件**：

    $$\mathbf X^\top\mathbf X\succ0 \iff\mathbf X\text{ 列满秩}.$$

    这里的 $\succ0$ 表示矩阵正定。

    证明略过。
    
    我们从统计学角度为什么需要列满秩。

    假设两个预测变量之间满足

    $$x_{i2}=2x_{i1},\qquad \forall i.$$

    回归模型为

    $$\begin{aligned}
    y_i
    &=\beta_0+\beta_1x_{i1}+\beta_2x_{i2}+\varepsilon_i\\
    &=\beta_0+(\beta_1+2\beta_2)x_{i1}+\varepsilon_i.
    \end{aligned}$$

    那么我们最多只能确定

    $$\beta_1+2\beta_2$$

    的值，无法分别确定 $\beta_1,\beta_2$。

    例如，

    $$(\beta_1,\beta_2)=(3,1),(1,2),(5,0)$$

    都会产生完全相同的线性拟合结果。

    这称为**模型的不可识别性（Identifiability）**。

### 5.3 利用随机设计框架与矩估计法

与一元线性回归类似，我们同样可以从统计学的角度出发，利用**矩估计法**（Method of Moments）来推导**最小二乘估计量**。

回到随机设计框架，记包含截距项的总体随机向量为

$$\mathbf Z=(1,X_1,\ldots,X_p)^\top.$$

**总体模型**为

$$Y=\mathbf Z^\top\boldsymbol\beta+\varepsilon.$$

在 $E[\varepsilon\mid\mathbf Z]=0$ 的条件下，

$$E[\mathbf Z\varepsilon]=\mathbf 0.$$

因此

$$E[\mathbf Z(Y-\mathbf Z^\top\boldsymbol\beta)]
=\mathbf 0.$$

整理得

$$E[\mathbf Z\mathbf Z^\top]\boldsymbol\beta
=E[\mathbf ZY].$$

**假设相关二阶矩存在，且矩阵可逆**，则

$$\boxed{
\boldsymbol\beta
=(E[\mathbf Z\mathbf Z^\top])^{-1}
E[\mathbf ZY].
}$$

使用样本矩代替总体矩：

$$E[\mathbf Z\mathbf Z^\top]
\longrightarrow
\frac1n\mathbf X^\top\mathbf X,$$

$$E[\mathbf ZY]
\longrightarrow
\frac1n\mathbf X^\top\mathbf y.$$

于是

$$\begin{aligned}
\hat{\boldsymbol\beta}
&=\left(\frac1n\mathbf X^\top\mathbf X\right)^{-1}
\left(\frac1n\mathbf X^\top\mathbf y\right)\\
&=\boxed{(\mathbf X^\top\mathbf X)^{-1}
\mathbf X^\top\mathbf y}.
\end{aligned}$$

在 **i.i.d. 抽样、相应二阶矩存在、总体矩阵正定**的条件下，依旧可以利用大数定律和连续映射定理证明相合性。

因此，我们现在已经拥有了三种理解同一个估计量的方式：

| 视角 | 核心思想 |
|---|---|
| 数理统计 | 总体矩方程与样本矩替换 |
| 数学优化 | 最小化残差平方和 |
| 线性代数 | 将响应向量正交投影到设计矩阵的列空间 |

重点关注第一种即可。