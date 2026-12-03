# DLP in Vector, SIMD, and GPU Architectures

## I. Introduction

- **SIMD(Single Instruction Multiple Data)** 架构能够充分利用**Data-Level-Parallelism**，主要应用于以下场景：
    - 基于矩阵运算的科学计算领域（matrix-oriented）
    - 处理媒体内容的图像和音频处理器（media-oriented）
- 相比 **MIMD (Multiple Instruction Multiple Data)** 架构，SIMD 具有更高的能源效率：
    - 每次执行数据操作时，只需要**获取一条指令**
    - 这一特性使得 SIMD 非常适合应用于个人移动设备
- SIMD 架构允许程序员继续保持**顺序化的编程思维**

SIMD Parallelism 类型：

- Vector Architectures
- SIMD extensions
- GPUs

## II. Vector Architectures

### 2.1 Introductions

始于1960年初, 基本思想：将多组数据元素读入“向量寄存器”，对这些寄存器执行运算，将结果**分散**写回内存

- 解决功耗瓶颈：以低复杂度实现高性能
- **无需检查向量内部的 Dependence，很规整**
- 多样性：64b x 64 = 32b x 128 = 16b x 256 = 8b x 512——多样的向量切分方式

目的就是“**将晶体管用在有用的地方**”，只要存在数据级并行性 DLP。

### 2.2 Execution Base Model: VMIPS Architecture

#### 2.2.1 Hardware Support

**VMIPS** 处理器示例架构：

![alt text](assets/image.webp)

向量处理器核心结构：

- **Vector Registers**
    - 每一个 Register 包含 64 个元素，每个元素 64 bit。
    - 多个 Register 行
    - RF has 16 个读端口、8 个写端口
- **Vector Functional Units**
    - 全流水
    - Data and control hazards are detected
- **Vector Load/Store Units**
    - 全流水
- **Scalar Registers**
    - 32 个通用 Registers
    - 32 个浮点 Registers

问题：

1. Stride/Memory bank 处提到的 "Memory Bank" 是否与 DRAM 层级中的 Bank 是同一概念。

#### 2.2.2 ISA

示例：

| Instruction | Operands | Function |
| :--- | :--- | :--- |
| **ADDVV.D** | **V1, V2, V3** | **Add elements of V2 and V3, then put each result in V1.** |
| **ADDVS.D** | **V1, V2, F0** | **Add F0 to each element of V2, then put each result in V1.** |
| SUBVV.D | V1, V2, V3 | Subtract elements of V3 from V2, then put each result in V1. |
| SUBVS.D | V1, V2, F0 | Subtract F0 from elements of V2, then put each result in V1. |
| SUBSV.D | V1, F0, V2 | Subtract elements of V2 from F0, then put each result in V1. |
| MULVV.D | V1, V2, V3 | Multiply elements of V2 and V3, then put each result in V1. |
| MULVS.D | V1, V2, F0 | Multiply each element of V2 by F0, then put each result in V1. |
| DIVVV.D | V1, V2, V3 | Divide elements of V2 by V3, then put each result in V1. |
| DIVVS.D | V1, V2, F0 | Divide elements of V2 by F0, then put each result in V1. |
| DIVSV.D | V1, F0, V2 | Divide F0 by elements of V2, then put each result in V1. |
| **LV** | **V1, R1** | Load vector register V1 **from memory starting at address R1**. |
| **SV** | **R1, V1** | Store vector register V1 **into memory starting at address R1.** |
| LWS | V1, (R1, R2) | Load V1 from address at R1 with stride in R2 (i.e., R1 + i × R2). |
| SWWS | (R1, R2), V1 | Store V1 to address at R1 with stride in R2 (i.e., R1 + i × R2). |
| LVI | V1, (R1+V2) | Load V1 with vector whose elements are at R1 + V2(i) (i.e., V2 is an index). |
| SVI | (R1+V2), V1 | Store V1 to vector whose elements are at R1 + V2(i) (i.e., V2 is an index). |
| CVI | V1, R1 | Create an index vector by storing the values 0, 1 × R1, 2 × R1, ..., 63 × R1 into V1. |
| S--VV.D | V1, V2 | Compare the elements (EQ, NE, GT, LT, GE, LE) in V1 and V2. If condition is true, put a 1 in the corresponding bit vector; otherwise put 0. Put resulting bit vector in vector-mask register (VM). The instruction S--VS.D performs the same compare but using a scalar value as one operand. |
| S--VS.D | V1, F0 | *(See description above)* |
| POP | R1, VM | Count the 1s in vector-mask register VM and store count in R1. |
| CVM | | Set the vector-mask register to all 1s. |
| MTC1 | VLR, R1 | Move contents of R1 to vector-length register VL. |
| MFC1 | R1, VLR | Move the contents of vector-length register VL to R1. |
| MVTM | VM, F0 | Move contents of F0 to vector-mask register VM. |
| MVFM | F0, VM | Move contents of vector-mask register VM to F0. |

#### 2.2.3 DAXPY Example

我们考虑同一个: $Y=aX+Y, L=64$ 的 DAXPY 程序在 Scalar Processor 和 Vector Processor 上的不同执行情况：

**Scalar Processor**:

```assembly
      L.D F0,a          ; load scalar a
      DADDIU R4,Rx,#512 ; last address to load
Loop: L.D F2,0(Rx)      ; load X[i]
      MUL.D F2,F2,F0    ; a x X[i]
      L.D F4,0(Ry)      ; load Y[i]
      ADD.D F4,F4,F2    ; a x X[i] + Y[i]
      S.D F4,9(Ry)      ; store into Y[i]
      DADDIU Rx,Rx,#8   ; increment index to X
      DADDIU Ry,Ry,#8   ; increment index to Y
      DSUBU R20,R4,Rx   ; compute bound
      BNEZ R20,Loop     ; check if done
```

- 需要：$2+9\times 64 = 578$ 条指令

**Vector Processor**:

```assembly
L.D F0,a         ; load scalar a
LV V1,Rx         ; load vector X
MULVS.D V2,V1,F0 ; vector-scalar multiply
LV V3,Ry         ; load vector Y
ADDVV V4,V2,V3   ; add
SV Ry,V4         ; store the result
```

- 只需要：$6$ 条指令

### 2.3 Vector Processor Execution and Performance

#### 2.3.1 Execution Example

VMIPS 代码中，`LV` 指令一次性**加载了整个向量**（比如 64 个元素），`MULVS.D` 指令一次性对**整个向量与一个标量**进行乘法操作，`ADDVV` 指令一次性**对两个向量进行加法操作**，最后 `SV` 指令一次性将结果存回内存。相比于常规 MIPS 代码需要循环处理每个元素，**Vector MIPS 代码大大简化了指令数量**，并且利用了数据级并行的优势。 

**但是，对于每种运算（例如 ADD, MUL），Processor 可能均只有一个功能单元，但是要处理的向量有 128 或者 512 个元素**：

我们极端一点，假设 FU 一次只能处理 1 个元素，那么就会出现如下情况：

**(1) Example 1**

![alt text](../../processors/parallel/assets/image-1.webp)

I1 在 ID 阶段时，I2 指令不会被取指，因为 I1 指令**还没有处理完所有的元素**。I1 的下一组元素会继续在 EXE 和 MEM 阶段中处理，但是我们已经**不用再软件上手动写循环了，硬件上会自动做掉**。
整个处理时间大概就是 **N(元素的个数) + 4** 的时间。

但是，如果我们考虑 Scalar Processor 执行完相同的任务需要多少时间：

- **考虑纯计算任务，忽略 Load 和 Store 的时间**，保证公平，因为上面图片中假设数据已经提前 Load 好了的
- 并且我们**假设 Branch Prediction 100% 准确**。
- 这样，一次循环迭代（如上面的代码）就只有：$9-3=6$ 条指令需要执行
- 因此，Scalar Processor 执行完相同的任务约需要：$6 \times N$ 个周期，**远大于 Vector Processor 的时间 $N+4$（当 $N$ 足够大时）**。

**(2) Example 2**

我们再看这样一项例子：

```assembly
ADDVV.D V1, V2, V3 ; V1=V2+V3
MULVV.D V4, V5, V1 ; V4=V5+v1
```

相邻两条指令存在 **RAW 数据依赖关系**，在 Vector Processor 中可以按照下图所示的方式**链式执行**。

![alt text](../../processors/parallel/assets/image-2.webp)

**No structural hazard**! I1 每处理一个元素，I2 就会在下一个周期处理该元素。这种操作叫做：chaining（链式操作）。好处就是如果相邻两条指令有 dependence，可以将两条指令**链接**起来，用**同样差不多 N 个周期的时间处理完两条指令**。当然，前提是功能单元有多个。

当然，前提是这里需要由独立的 ADD FU 和 MUL FU 独立执行，内存访问也需要能够并行。

上面两个案例研究的是一种**每个向量 FU 每周期处理一个元素**的简化执行模型，后续引入 Multiple Lanes 才会考虑一个多个功能单元（一个周期处理多个元素）的情况。我们首先希望研究多条向量指令如何被调度，以及向量指令之间的 Structural Hazard、Data Hazard 如何影响执行时间，而不是立即引入多 Lane 的额外复杂性。

#### 2.3.2 Convoy, Chaining, and Chime

- **Convoy**：解决哪些向量指令可以安排在一起执行的问题，主要受硬件结构资源约束。
- **Chaining**：解决具有 RAW 依赖的向量指令能否重叠执行的问题。
- **Chime**：在简化性能模型中，衡量一个 Convoy 的执行时间。

##### Convoy

Convoy 是一组能够在**不存在 Structural Hazard** 的情况下**重叠执行**的向量指令。如果指令间存在 **RAW 依赖**，则需要通过 **Chaining 等机制**支持其重叠执行。

假设处理器具有一条 ADD Pipeline、一条 MUL Pipeline 和一条 Vector Load/Store Pipeline（LSU）。

那么：

```assembly
ADDVV.D V1, V2, V3
MULVV.D V4, V5, V6
```

这两条指令分别占用 ADD FU 和 MUL FU，而且不存在数据依赖。因此可以划分到同一个 Convoy。

而：

```assembly
ADDVV.D V1, V2, V3
ADDVV.D V4, V5, V6
```

两条指令都需要持续占用同一条 ADD Pipeline，因此不能划分到同一个 Convoy。

这就是 **Structural Hazard 对 Convoy 划分的约束**。

> 需要注意，同一 Convoy 中的指令**不要求在完全相同的时钟周期启动**。它们可能因为取指、发射和操作数就绪时间不同而存在若干周期的偏移。Convoy 描述的是**执行上的可重叠性，而非同周期发射**。正如上面的 Example 2 示例。

##### Chaining

Chaining 是指**向量指令之间的逐元素数据转发**

考虑：

```
I1: ADDVV.D V1, V2, V3
I2: MULVV.D V4, V5, V1
```

这两条向量指令存在 RAW 依赖，即 `I1` 写入的 `V1` 是 `I2` 的源操作数。MUL 完全没有必要等待 ADD 指令执行完成，**只需要等待其对应元素的计算结果就绪**。ADD 每周期产生一个新元素的结果，MUL 可以在这些结果陆续就绪后，每周期消耗一个元素。这样，两条存在 RAW 依赖的向量指令，就可以在不同 FU 中形成流水化执行。

从**硬件实现**上看，Chaining 通常依赖于：

- **支持逐元素转发**的 Bypass/Forwarding 数据通路，或者等效的操作数就绪机制。
- 具备**流水化操作能力的 Vector FU**。
- 正确管理向量寄存器**依赖**和元素就绪状态的控制逻辑。
  
Convoy 不要求两条指令之间不存在 RAW 依赖，只要满足 Chaining 支持，两条指令仍然可以属于同一个 Convoy。

##### Chime

**Chime**: "Unit of time to execute one convoy"。

可以理解为向量处理器性能分析中的一种抽象时间单位，即**执行一个 Convoy 所需的时间**。Chime 的长度取决于：

- 需要处理的向量元素数量 $n$
- Vector FU 一次能够并行处理的元素个数 $p$

那么，如果我们忽略 Startup Time，则有：

$$1 \text{ Chime} = \left\lceil \frac{n}{p} \right\rceil \text{Clock Cycles}$$

假设一个程序可以划分成 $m$ 个 Convoy，那么总的执行时间为：

$$T_{\text{exec}} \approx m \times \left\lceil \frac{n}{p} \right\rceil \text{Clock Cycles}$$

#### DAXPY Example

Code

```assembly
LV V1,Rx          ;load vector X
MULVS.D V2,V1,F0  ;vector-scalar multiply
LV V3,Ry          ;load vector Y
ADDVV.D V4,V2,V3  ;add two vectors
SV Ry,V4          ;store the sum
```

打包成 Convoy 后：

```assembly
Convoy 1: LV MULVS.D
Convoy 2: LV ADDVV.D
Convoy 3: SV
```

这样，只需要 $3 \text{ Chimes} = 3 \times 64 \text{ cycles} = 192 \text{cycles}$ 个时钟周期。

### 2.4 Enhancements

我们之前假设每个周期处理 1 个元素、没有条件分支，这在实际 Vector Processor 中是不成立的。至少需要考虑如下实际因素：

- $> 1$ element per clock cycle: 真实 Processor 通过 **Multiple Lanes** 提升吞吐率。
- Non-64 wide vectors: 真实**程序循环长度不固定**，引入 **Vector Length Register (VLR)** 和 **Strip Mining**
- IF statements in vector code: 引入 **Vector Mask Registers (向量掩码)** 解决条件分支问题。
- Memory system optimizations to support vector processors: 为 Vector Processor 设计专用的 Memory System。
- Multiple dimensional matrices & Sparse matrices: 多维矩阵和稀疏矩阵的处理优化（稀疏矩阵通常会导致低效的向量化）
- Programming a vector computer: 编译器如何自动做向量化。

#### 2.4.1 Multiple Lanes

之前我们假设一个 Chime 需要 \(N\) 个周期（每个周期算 1 个元素）。如果 \(N=64\)，算一个 Chime 就要 64 个周期，这太慢了。

解决方案就是引入**多通道（Multiple Lanes）**。
如下图，硬件被划分成了 4 个 Lane（Lane 0 ~ Lane 3）。

![alt text](assets/image-1.webp)

每一个 Lane 内部都有自己的 **Vector Register 的切片**（比如 Lane 0 存 0, 4, 8... 号元素）、自己的 **FP Adder** 和 **FP Multiplier**。原本 1 个时钟周期只能做 1 个元素的加法，现在有 4 个加法器，一个时钟周期可以同时处理 4 个元素（`A[0]+B[0]`, `A[1]+B[1]`, `A[2]+B[2]`, `A[3]+B[3]`）。

关键特性：

* **64-cycle per chime to 16-cycle (4 lanes)**：原本一个 Chime 需要 64 个周期，现在硬件有 4 条 Lane，一个 Chime 只需 64 / 4 = 16 个周期！**性能直接提升了 4 倍**。
* **No communication between lanes**：**Lane 与 Lane 之间没有直接的数据通信**。计算 `A[0]` 和 `A[1]` 是绝对独立的，不需要跨 Lane 传递数据。
* **Individual port for each lane**：每个 Lane 都有**独立的端口**。
* **Easy to implement and scale**：因为不需要跨 Lane 通信，FU 和 Register 设计简单，很容易扩展。
* **Vector load-store unit**：4 个 Lane **共享一个统一的访存单元**。这意味着如果访存跟不上，再多的计算 Lane 也会空转。


#### 2.4.2 Vector Length Register (VLR)

在基础 VMIPS 模型中，硬件向量寄存器长度是固定的（比如 $64$ 个元素），我们称之为 **MVL (Maximum Vector Length，最大向量长度)**。
但实际程序中的循环次数 $n$ 随机变化：

* $n < \text{MVL}$（例如只需要处理 $17$ 个元素）。如果硬件依旧盲目处理 $64$ 个元素，不仅浪费时钟周期，还可能越界访问非法内存地址导致 Page Fault。
* $n > \text{MVL}$（例如 $n = 150 > 64$），一个向量寄存器装不下。

##### Vector Length Register (VLR)

为了解决长度不匹配，硬件中增加了一个控制寄存器 **VLR**（指令集里常写作 `VL`，上文 ISA 表中的 `MTC1 VLR, R1` 和 `MFC1 R1, VLR` 指令）。

**工作机制**：每次发射向量指令（如 `LV`, `ADDVV.D`）时，硬件控制逻辑不会默认处理 `MVL` 个元素，而是只处理 `VLR` 个元素（索引 `0` 到 `VL - 1`）。

**对性能模型（Chime）的影响**：在有 $p$ 个 Lane 的处理器上，一个 Chime 的执行时间从固定 $\lceil \text{MVL} / p \rceil$ 变为：

$$1 \text{ Chime} \approx \left\lceil \frac{\text{VL}}{p} \right\rceil \text{ Clock Cycles}$$

`VL` 之后的元素根本不会进入功能单元流水线，这既节省了周期，也避免了无效翻转带来的**动态功耗**。

##### Strip Mining

当 $n > \text{MVL}$ 时，单靠 VLR 不够，需要编译器将长度为 $n$ 的循环切成若干个不超过 `MVL` 的“条带”，这就是 **Strip Mining，条带挖掘**。

下方是一段 C 语言等价伪代码，我们首先处理**余数部分**（`VL = n % MVL`），然后再处理**整条带部分**（`VL = MVL`）：

```c
low = 0;
VL = (n % MVL);                        /* find odd-size piece using modulo op % */
for (j = 0; j <= (n/MVL); j=j+1) {     /*outer loop*/
    for (i = low; i < (low+VL); i=i+1) /*runs for length VL*/
        Y[i] = a * X[i] + Y[i] ;       /* main operation */
    low = low + VL;                    /*start of next vector*/
    VL = MVL;                          /*reset the length to maximum vector length*/
}
```

#### 2.4.3 Vector Mask Registers

在前面章节介绍的 [ILP 技术](../instruction-level-parallelism-1/index.md)中，遇到 `if (X[i] != 0)` 这种循环内分支，我们通过 **Tournament/TAGE Predictor** 预测跳转方向，利用 **Tomasulo + ROB** 做 Speculative Execution，预测错误后 Flush 掉 ROB, RS 和 `Qi` 等结构并重发指令。

但在 **Vector Processor** 中，我们没法做到向上面这样极细粒度的控制——**向量处理器本身就不是为嵌套分支、复杂控制流设计的**，它最适合的就是处理**规整的、规律化的、没有分支的循环**。

##### Vector Mask Register (VM)

既然不能“控制流分叉”，那就把 **Control Dependence** 转化为 **Data Dependence**。这在 Compiler 中称为 **If-conversion**，或者**谓词执行 (Predication Execution)**。

硬件引入了一个位向量寄存器——**Vector Mask Register (`VM`)**。如果向量最大长度是 `MVL`，那么 `VM` 就是一个 **`MVL` bit 的寄存器**，每一位 `VM[i]` 对应控制向量的第 `i` 个元素（`1` 表示启用/使能，`0` 表示禁用/屏蔽）。

在引入 VM 后，如果我们想要执行一段这样的程序：

```c
for (i = 0; i < 64; i=i+1)
    if (X[i] != 0)
        X[i] = X[i] - Y[i];
```

那么便得到如下的指令流序列：

```assembly
LV      V1, Rx      ; 把数组 X 加载到向量寄存器 V1
LV      V2, Ry      ; 把数组 Y 加载到向量寄存器 V2
L.D     F0, #0      ; 标量浮点寄存器 F0 置 0.0
SNEVS.D V1, F0      ; 【关键】比较 V1[i] != F0，结果写入掩码寄存器 VM[i] (1 或 0)
SUBVV.D V1, V1, V2  ; 在 VM 掩码控制下执行减法：仅当 VM[i]==1 时，结果才写回 V1[i]
SV      Rx, V1      ; 将 V1 存回数组 X
```

* **`SNEVS.D`**：即 *Set Not Equal Vector-Scalar Double*。它逐元素对比 `V1` 和 `F0`，生成 64 位的掩码 `VM`。必须在执行受控运算前先配置好 `VM`。
* 一旦 `VM` 被修改，**后续所有的向量指令都会默认受 `VM` 控制**！因此，在这个 `if` 代码块结束之后，如果后面还有正常的向量运算，必须执行 **`CVM`** 指令，把 `VM` 重新全置为 `1`。
* 如果是 `if ... else ...` 结构怎么办？只需把 `VM` 按位取反（或用 `MVFM` 移到标量寄存器取反再用 `MVTM` 移回来），再执行 `else` 部分的向量指令即可。

##### Hardware Support

从硬件电路来看，“禁用第 `i` 个元素”**并不是**让流水线跳过这个元素不走。

通常的硬件实现方式是：

1. `SUBVV.D` 依然按部就班地让所有 $64$ 个元素**流过Pipeline**。
2. 在流水线的 **Write-Back（写回）或 Commit 阶段**，控制逻辑读取 `VM[i]` 的值，直接将其接到目标向量寄存器（或访存单元）的 **Write-Enable (WE) 写使能端**：
    * 若 `VM[i] == 1`：正常将计算结果写入 `V1[i]`（或在 `SV` 时写入内存）。
    * 若 `VM[i] == 0`：**拉低写使能信号**，`V1[i]` 保持原来的旧值 `X[i]` 不变。同时**屏蔽该元素可能触发的异常**
        * 比如如果代码是 `if (X[i] != 0) Y[i] = 1.0 / X[i]`，当 `X[i]==0` 时虽然算了除零，但因为 `VM[i]==0`，硬件必须抑制 Divide-by-Zero 异常，否则程序会崩溃。

> *补充：从低功耗设计角度，一些现代硬件也会利用 `VM[i]==0` 在进入 ALU 前做 Operand Isolation 或 Clock Gating 来省电，但执行周期通常不变。*

##### Disadvantages

1. **执行时间没变少**：如上所述，即使 `VM` 里有一半是 `0`，硬件依然要消耗完整的 Chime 周期（例如 64 个元素、4 条 Lane 依然要跑 $64/4 = 16$ 个周期），因为**不能跨元素压缩跳过空位**。
2. **有效浮点运算次数减少**：假设 `X[i] != 0` 的比例只有 $20\%$，那么这 16 个周期里只有 $20\%$ 的计算结果是真正有用的，其余 $80\%$ 的算力都在空转做无用功。因此**实际有效吞吐率会按比例暴跌**。
3. **引入了额外指令开销**：为了处理 `if`，额外增加了 `L.D` 和 `SNEVS.D`，以及后续恢复用的 `CVM`。`SNEVS.D` 本身就要占用**一个 Chime 的时间**做比较，进一步拉低了整体 GFLOPS。

### 2.5 Memory System Support

#### 2.5.1 Needs of Memory System for Vector Processor

普通 Superscalar 处理器和 Vector 处理器对 Memory System 的设计哲学截然不同：

1. **关注点不同：Latency vs. Bandwidth**
    * **Superscalar**：靠大 Cache 和 ROB/Tomasulo 追求**低延迟**，一次只有少数几条 Load In-flight（受限于 Load Queue 和 MSHR 数量，比如 16~32 个未命中请求）。
    * **Vector**：一条 `LV` 瞬间产生 **大量并发访存请求**。向量机不怕第一次访问延迟高（哪怕延迟几百个周期，只要靠后面几十个元素流水线式摊平就行），怕的是**吞吐率（带宽）不够**，导致计算 Lane 空闲。
2. **访存模式对 Cache 极不友好**
    * Superscalar 依赖**时间和空间局部性**，Cache Hierarchy 用 Cache Line 能够很好地处理。。
    * Vector 常常**流式处理超大数组**，远超 LLC 容量，Cache **命中率极低**；或者做 **Non-unit Stride / Scatter-Gather** 式访存——每次只取 64B Cache Line 里的 8B，**白白浪费 $87.5\%$ 的内存总线带宽**，还会把 Cache 里有用的标量数据冲刷掉。

因此，Vector Memory System 必须具备三大特殊支持：

- **多 Bank 高并发支持**
- **非单位步长访存**
- **Scatter-Gather 访存**。

#### 2.5.2 Memory Banks

这里的 Memory Bank 并非 [DRAM 层次结构笔记](../../../self-cultivation/digital-ic/architecture/memory-hierarchy/dram_structure/index.md#23-bank) 中的 Bank 层级，而是**Vector Processor 专用的 Memory Bank**，它们通常是**独立的 DRAM Channel**，每个 Bank 都有自己的地址控制器和数据总线，可以同时接收完全无关的地址。

Vector Processor 对 Memory Bank 的要求包括：

1. **High Throughput**：第一次访问主存延迟很大，但在矢量流水线中这是“一次性启动开销（Startup Time）”，只要后续每个周期能稳定吐出数据，平均每个元素的延迟就接近 1 周期。
2. **Spread accesses across multiple banks**：采用 **低位交叉编址（Low-order Interleaving）**。假设有 $M$ 个 Bank，第 $i$ 个字（Word/Element）的物理地址映射到 `Bank_ID = Word_Address mod M`。这样连续访问数组时，请求会像发牌一样依次落到 Bank $0, 1, 2, \dots, M-1$。**多 Bank 并行访问就可以摊平总延迟**。
3. **每个 Bank 独立控制寻址**：这是关键！普通的 DRAM Burst 传输只需要给一个首地址，后面地址自动 +1。但为了支持后面的 **Stride** 和 **Scatter-Gather**，各个 Bank 必须能接收彼此毫不相干的地址（通常通过 Crossbar 交叉开关或独立控制器连接）。


#### 2.5.3 Stride

**场景示例：矩阵乘法**：

```c
for (i = 0; i < 100; i=i+1)
    for (j = 0; j < 100; j=j+1) {
        A[i][j] = 0.0;
            for (k = 0; k < 100; k=k+1)
                A[i][j] = A[i][j] + B[i][k] * D[k][j];
        }
```

观察代码里的 `B[i][k] * D[k][j]`。C 语言**按行主序（Row-Major）存储数组**：

* 固定 `i`，遍历 `k` 访问 `B[i][k]`：地址是连续的（相邻元素差 8 字节），这叫 **Unit Stride（单位步长，Stride=1）**。
* 固定 `j`，遍历 `k` 访问 **`D[k][j]`**（沿矩阵的**列**方向扫描）：每往下走一行，内存地址就要跳过整整一行 $D$（$100$ 个双精度浮点数 = $800$ 字节）。这种间隔不为 1 个元素的访问叫 **Non-unit Stride（非单位步长）**。

在向量处理器中，为了支持非单位步长访问，**要给软件层面暴露专用指令**：

* `LVWS V1, (R1, R2)`：基地址在 `R1`，步长在 `R2`，第 `i` 个元素地址为 `R1 + i * R2`。
* `SWWS (R1, R2), V1`：同理，存储时也可以指定步长。

**核心价值**：内存里的数据可能是分散分布（间隔 800 字节），但 `LVWS` 把它们抓进向量寄存器 `V1` 后，在 `V1` 内部就变成了**紧凑连续排列**的向量。这样后面的 `MULVV`/`ADDVV` 和 Multiple Lanes 就能像处理**普通连续数组一样全速计算**，**完全不用操心内存布局**。

但在 Load/Store 执行的**硬件层面**，这又会带来很多麻烦的问题：**Bank Conflict**。

看如下示例。

!!! Example "Bank Conflict"
    首先定义**两个核心时间参数**：
        
    1. **Bank Busy Time（存储体忙时间，$B = 6$ cycles）**：一个 Bank 收到一次请求后，在完成内部操作恢复空闲之前，**至少需要间隔 6 个周期**才能接收下一次对**同一个 Bank** 的请求。（类比 DRAM 里的 $t_{RC}$）。
    2. **Total Memory Latency（总内存延迟，$L = 12$ cycles）**：从发出某个元素的请求到该元素数据返回处理器所需的时间。

    **任务案例**：**$M = 8$ 个 Memory Banks**，加载 **64 个元素**，假设处理器每周期最多向内存系统发射 1 个元素请求。

    1. **情况 A：Stride = 1（无冲突）**
        * 元素 $0 \sim 7$ 在 $t = 1 \sim 8$ 依次发往 Bank $0 \sim 7$。
        * 元素 $8$ 在 $t = 9$ 再次访问 Bank 0。此时距离 Bank 0 上次被访问（$t=1$）已经过去了 $8$ 个周期。因为 $8 \ge \text{Bank Busy Time}(6)$，Bank 0 早就空闲了！**全程无停顿（No collide）**。
        * 最后一个元素（第 63 号）在 $t = 64$ 发射。
        * **总时间** = $64 + 12 = 76$ cycle。
    2. **情况 B：Stride = 32（严重冲突）**
        * 计算 Bank 号：`Bank_ID = (Base + i * 32) mod 8`。因为 $32$ 是 $8$ 的整数倍，所有 64 个元素算出来的模数完全一样——**全部 64 次请求死死撞在同一个 Bank 上！**
        * 此时处理器发射节奏被迫变成：
            * 元素 0 在 $t = 1$ 发射（占用 Bank 0，持续 6 周期）。
            * 元素 1 必须等到 $t = 7$ 才能发射。
            * 元素 2 必须等到 $t = 13$ 才能发射。
            * ……
            * 最后一个元素（第 63 号）在第 $t = 6 \times 63 + 1= 379$ 周期才能发射！
        * 加上第 63 号元素本身的延迟与完成时间 $12$：
        * **总时间** = $379 + 12 = 391$ cycles。性能直接暴跌超过 **5 倍**！

#### 2.5.4 Scatter-Gatter

这页解决的是比固定 Stride 更极端的场景——**Sparse Matrix** 或图计算/不规则指针访问。

**场景示例：稀疏矩阵**

> 利用索引向量 K、M 来标示 A、C 中的非零元素

```c
for (i = 0; i < n; i=i+1)
    A[K[i]] = A[K[i]] + C[M[i]];
```

为什么既不能用普通 `LV`，也不用前一讲的 `Vector Mask`？**

* 稀疏矩阵中大部分元素都是 $0$。如果用 `Vector Mask`，把整个矩阵读进来再**屏蔽大部分元素**，内存带宽和计算资源就全白费了。
* 所以稀疏矩阵通常只把**非零元素压缩存起来**，用**索引数组**（Index Vectors `K`, `M`）记录这些非零元素原本在什么位置。例如：`A[K[i]] = A[K[i]] + C[M[i]]`。

同样，这也需要**向软件层面暴露指令集接口**：

* **Gather (`LVI V1, (R1+V2)`)**：把分散在内存各处（地址 `R1 + V2[i]`）的数据**聚集**到一个紧凑的向量寄存器 `V1` 中：$V1[i]=\text{Mem}[R1 + V2[i]]$
* **Scatter (`SVI (R1+V2), V1`)**：计算完后，再把 `V1` 的数据**分散**写回到各自对应的内存地址 `R1 + V2[i]` 中：$\text{Mem}[R1 + V2[i]] = V1[i]$

**代码流程追踪**：

1. `LV Vk, Rk` / `LV Vm, Rm`：先把索引数组 `K` 和 `M` 读入向量寄存器（索引数组本身是连续存放的，Unit Stride）。
2. `LVI Va, (Ra+Vk)` / `LVI Vc, (Rc+Vm)`：**Gather**，硬件依次用基址加上向量寄存器里的偏移量，生成 64 个内存地址，取回数据填满 `Va` 和 `Vc`。
3. `ADDVV.D Va, Va, Vc`：现在**数据规整地存在向量寄存器里**，执行加法。
4. `SVI (Ra+Vk), Va`：**Scatter**，写回分散的内存地址。

示意图：

![scatter-gather](assets/scatter-gather.svg)

**痛点："Bank Conflict，并且运行前未知"**：

* 前一节我们介绍的 Stride 冲突，只要代码写定了 `Stride=32`，**编译期**就能发现甚至靠 Padding 优化掉。
* 但 `LVI`/`SVI` 的访存地址是由**运行时数组 `Vk` 里的数值**决定的！编译器在编译阶段根本不知道 `K[0]` 和 `K[1]` **会不会恰好落到同一个 Memory Bank 上**。因此只能依赖硬件在**运行时动态检测**并靠 Stall 解决冲突，这也是不规则计算在向量机和 GPU 上带宽利用率往往不如稠密矩阵高的主要原因。

### 2.6 Evaluation

#### 2.6.1 Advantages

1. **Fetch 压力骤减**：一条向量指令等效于几十甚至上百条标量指令，大幅降低了 I-Cache 带宽压力和取指能耗。
2. **Issue 与控制逻辑极简**
    * **减轻分支预测压力**：原本靠循环条件跳转控制迭代，现在**硬件自动循环处理**，消除了大量循环分支指令。
    * **依赖检查硬件极其简单**：无需像 Superscalar 那样，用庞大的 Tomasulo / Issue Queue 去实时追踪大量 In-flight 指令的 RAW/WAR/WAW 依赖。向量内部各元素天然独立，硬件只需在**向量指令级**检查寄存器依赖和 Chaining 即可。
3. **更流线化的访存**：`LV`/`LVWS` 提前向存储系统声明了规律的访存模式（基址 + 步长），主存长达几十上百周期的 **Startup Latency** 被均摊到了整个向量的所有元素上。

#### 2.6.2 Disadvantages

1. **无法脱离标量单元独立存在**：依然需要完整的标量整数/浮点流水线来**处理控制流、地址计算和不可向量化的串行部分**。受限于 **Amdahl 定律**，标量部分会成为最终瓶颈。
2. **难以 Precise Exceptions**
    * **对比 ROB**：Superscalar 靠 ROB 保证按序 Commit，发生异常时可以 Flush 回滚。
    * **向量痛点**：一条向量指令会连续修改 64 个元素。如果在执行到第 40 个元素时触发了 **Page Fault** 或浮点异常，前 39 个元素可能已经写回并覆盖了源寄存器甚至写入了内存，**几乎无法简单回滚**，只能通过复杂的硬件断点记录或缓冲机制来恢复。
3. **高度依赖软件/编译器向量化**：Pointer Aliasing、复杂循环依赖常常让编译器自动向量化失败，往往需要程序员手动改写甚至手写汇编/Intrinsics。
4. **小向量效率低**：当 `VL` 很小时，功能单元的流水线启动时间和内存 Startup 延迟无法被有效摊平，此时吞吐优势荡然无存，甚至不如直接用标量核。
5. **适用面窄**：仅适合矩阵计算、图像处理、科学仿真等**富含规则 DLP 的应用**。面对控制流密集、大量指针跳转的通用程序（如操作系统、编译器、数据库）几乎无能为力。
6. **需要昂贵的专用高带宽存储系统**：普通 CPU 靠大容量 Cache 就能遮掩较低的 DRAM 带宽；而向量机必须配套 **多 Bank 交叉编址 + 独立地址控制** 的高带宽存储体系，硬件造价和功耗开销很高。

正是因为独立 Vector Processor “造价高、通用性差、专用内存太贵”，通用 CPU 后来**折中演化**出了 **SIMD Extensions（如 x86 AVX，直接复用标量核的 Cache、ROB 和 MMU）**，而把对极致高并发、高带宽的追求交给了**GPU**。

## III. SIMD Extensions

### 3.1 SIMD Extensions

**SIMD Extensions** 是在传统标量处理器的 ISA 和执行单元基础上，增加能够对多个数据元素执行相同操作的指令，以利用 **DLP**。

- **基本思想：** 将多个较窄的数据元素（如 8-bit、16-bit）**打包到一个较宽的寄存器中**，通过一条 SIMD 指令同时处理多个元素。
- **应用场景：** 图像处理（如 8-bit RGB + 8-bit Alpha）、音频处理（8-bit/16-bit 数据）等。
- **硬件实现：** 对于整数加法，可以通过分割较宽加法器的 Carry Chain，使不同数据元素之间的进位相互独立，从而实现多个窄位宽加法并行执行。其他操作则需要相应的并行运算逻辑。

例如，128-bit SIMD Register 可以容纳：

- 16 个 8-bit 整数
- 8 个 16-bit 整数
- 4 个 32-bit 整数或单精度浮点数
- 2 个 64-bit 整数或双精度浮点数

因此，同样是 128-bit 寄存器，**不同数据类型的 SIMD 指令可以复用同一个物理寄存器来实现不同的功能**。这是 SIMD Architecture 相比于 Vector Architecture 的一个显著特点。当然，这也给 Hardware Support 和 Compiler Optimization 带来了挑战。

**与传统 Vector Architectures 的区别：**

| 特征 | 传统 Vector Architecture（如 VMIPS） | 经典 SIMD Extensions |
|---|---|---|
| 向量长度 | 通过 VLR 控制有效向量长度 | 通常**由指令宽度和元素类型**确定 |
| 向量寄存器 | 独立的 Vector Register File | CPU 内部**扩展的 SIMD Register** |
| 访存模式 | 支持 Unit-Stride、Strided、Scatter-Gather | 早期主要支持连续数据访存 |
| 条件执行 | 支持 Vector Mask Register | 早期通常缺少专用 Mask Register |
| 实现方式 | 专门设计的向量执行架构 | **扩展现有处理器的 ISA 和执行单元** |

> 上述区别主要针对的是**早期固定宽度 SIMD Extensions**。现代 AVX2、AVX-512 等已经引入 Gather、Scatter、Mask 等功能。

### 3.2 SIMD Extensions Examples

以 Intel x86 处理器的 SIMD 指令集扩展为例：

| SIMD Extension | 寄存器宽度 | 典型并行操作 |
|---|---|---|
| MMX | 64-bit | 8 × INT8、4 × INT16 |
| SSE 系列 | 128-bit | 8 × INT16、4 × FP32、2 × FP64 |
| AVX | 256-bit | 8 × FP32、4 × FP64 |
| AVX2 | 256-bit | 扩展支持 256-bit 整数 SIMD 运算 |
| AVX-512 | 512-bit | 更宽的数据并行，支持专用 **Mask Registers** |

其中，SSE 表中包含后续 SSE2 等扩展提供的数据类型支持，并非初代 SSE 就支持上述所有操作。

### 3.3 SIMD Example: DAXPY

考虑此前 Vector Architecture 部分讨论过的 DAXPY：

`Y[i] = a * X[i] + Y[i]`

假设向量长度为 64，每个元素都是 64-bit 双精度浮点数 FP64，采用 256-bit SIMD 指令：

- 每条 SIMD 运算指令可并行处理 **4 个 FP64 元素**。
- 每次循环处理 4 个数据元素，因此需要执行 `64 / 4 = 16` 次循环。
- 我们使用 `L.4D`、`MUL.4D`、`ADD.4D`、`S.4D` 等示意指令表示一次处理 4 个双精度元素的操作。

见如下指令流序列：

```assembly {data-green-lines="2 3 4"}
      L.D F0,a           ; load scalar a
      MOV F1,F0          ; copy a into F1 for SIMD MUL
      MOV F2,F0          ; copy a into F2 for SIMD MUL
      MOV F3,F0          ; copy a into F3 for SIMD MUL
      DADDIU R4,Rx,#512  ; last address to load
Loop: L.4D F4,0[Rx]      ; load X[i], X[i+1], X[i+2], X[i+3]
      MUL.4D F4,F4,F0    ; a*X[i],a*X[i+1],a*X[i+2],a*X[i+3]
      L.4D F8,0[Ry]      ; load Y[i], Y[i+1], Y[i+2], Y[i+3]
      ADD.4D F8,F8,F4    ; a*X[i]+Y[i], ..., a*X[i+3]+Y[i+3]
      S.4D 0[Ry],F8      ; store into Y[i], Y[i+1], Y[i+2], Y[i+3]
      DADDIU Rx,Rx,#32   ; increment index to X
      DADDIU Ry,Ry,#32   ; increment index to Y
      DSUBU R20,R4,Rx    ; compute bound
      BNEZ R20,Loop      ; check if done
```

> 注意，有如下细节需要明晰：
>
> - `MOV F1,F0` 等指令是为了将标量 `a` 复制到: `F1`, `F2`, `F3`，用途见下方。
> - `L.4D F4, 0[Rx]` 这里虽然只写了 `F4`，但是实际上它会**一次性加载从 `0[Rx]` 开始的 4 个连续双精度浮点数**到 `F4`、`F5`、`F6`、`F7` 四个寄存器中。这里因为指令**编码空间有限而没有展开**，而是用这种方式**静默处理**。
> - 后面的 `MUL.4D`、`ADD.4D`、`S.4D` 也是类似的处理方式。所以我们才需要在上方把 `a` 复制到多个寄存器中（`F0, F1, F2, F3`），**目的就是在 SIMD 运算中使用**。


**指令数量对比：**

| Architecture | Instruction Count |
|---|---:|
| Scalar MIPS | `9 × 64 + 2 = 578` |
| VMIPS | `6` |
| 256-bit SIMD | `9 × (64 / 4) + 5 = 149` |

其中，SIMD 版本每次循环**仍然需要 Load、Multiply、Add、Store、地址更新以及循环控制等指令**，但**每轮可以同时处理 4 个元素**，从而减少循环次数与动态指令数量。

### 3.4 Advantages and Limitations

**Advantages：**

1. **硬件扩展成本相对较低：** 相较于构建独立的传统向量处理器，可以**在现有 CPU 执行架构中增加 SIMD 运算能力**，特别是整数运算逻辑。
2. **额外架构状态较少：** 相比**大型专用 Vector Register File**，经典 SIMD 扩展通常**只需增加较少的寄存器和控制状态**。
3. **降低指令处理开销：** 一条 SIMD 指令可处理多个元素，减少动态指令数量及取指、译码、发射开销。
4. **适合规则的数据并行计算：** 连续、规则的数据布局有利于 SIMD Load/Store 和顺序执行。

**Limitations：**

1. **固定数据并行宽度：** 经典 SIMD Extensions 的单指令元素数量由指令格式和数据类型决定，**处理更长的数组仍然需要循环**。
2. **仍依赖存储系统带宽：** SIMD 扩展提高计算吞吐率后，Memory Bandwidth 可能成为性能瓶颈。


**Programming：**

SIMD 程序主要通过以下方式编写：

- **Library：** 使用经过 SIMD 优化的数学计算或媒体处理库。
- **Assembly / Intrinsics：** 显式编写 SIMD 指令或使用编译器提供的 SIMD Intrinsics。
- **Compiler Auto-Vectorization：** 编译器识别循环中的数据并行性，将标量计算自动转换为 SIMD 指令。

总体而言，**SIMD Extensions 通过增加每条指令处理的数据元素数量，在相对有限的硬件扩展成本下提高 DLP 利用率**。其性能收益取决于程序能否有效向量化，以及计算资源与访存系统之间的匹配程度。