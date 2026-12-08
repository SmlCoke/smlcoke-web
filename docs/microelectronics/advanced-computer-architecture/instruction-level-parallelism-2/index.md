# Instruction-Level Parallelism (ILP) and Its Exploration (Part 2)

## V. Dynamic Scheduling

### 5.1 Introduction

#### 5.1.1 Motivation

观察如下 Simple Pipeline 中的指令流序列：

```assembly
DIV.D F0, F2, F4       ; 浮点除法极慢（比如要 20~40 个周期）
ADD.D F10, F0, F8      ; 依赖 F0（RAW 真依赖），必须等 DIV.D 算完
SUB.D F12, F8, F14     ; 和前面两条完全无关！← 却被迫一起堵死
```

在例如 RISC-V 经典五级流水线等简单流水线中，ID 阶段集成了“译码 + 冒险检测 + 读操作数 + 发射到执行单元”所有功能。
如果不考虑额外旁路转发，当 `ADD.D` 因为缺少 `F0` 停在 ID 阶段时，它就只能被迫 Stall，**把后面完全独立的 `SUB.D` 也死死堵在了 IF/ID 阶段**，导致**浮点减法器明明闲着却拿不到指令去干活**。

又如，**Compiler 在编译时，不知道运行时的突发状况**：

- 比如某条 `load` 指令突然遇到了 Cache Miss
- 在执行时遇到了中断
- `ld x5 0(x7)` -> `sd x6 0(x8)` 编译器无法确定是否指向同一块内存，因此无法执行重排调度。

这时候，**因为代码顺序早就定死了**，Pipeline 只能 Stall——**这种问题是 Software Scheduling 无法解决的**。

**Dynamic Scheduling（动态调度）被引入以解决这一问题**。核心思想：**打通超车通道——In-order issue, OOO execution & completion**

动态调度的本质就是**硬件在运行时重新安排指令的执行顺序**，例如，对于上述代码，如果我们将 `ID` 阶段拆成两步：

1. **Issue（顺序发射）**：按程序顺序译码，只检查**结构冒险**（比如对应的功能部件缓冲区还有没有空位）。只要有空位，哪怕操作数还没准备好，也先让指令进场到缓冲区里“坐着等”，**不要占着车道堵住后面的指令**。
2. **Execute（乱序执行）**：缓冲区里的指令各自盯着自己需要的操作数。一旦某条指令的操作数齐了，它就立刻发射到功能单元开始算。

于是流水线变成了：**顺序发射（In-order issue）$\rightarrow$ 乱序执行（OOO execution）$\rightarrow$ 乱序完成（OOO completion）**。

在上面的例子里，`DIV.D` 正在计算，`ADD.D` 进缓冲区里等着 `F0`，而 `SUB.D` 紧跟着进来发现 `F8, F14` 都是现成的，**立刻超车算完并写回结果**！

> **提前埋个伏笔**：
> 注意这里写的是 `OOO Completion`。如果允许指令“乱序完成并直接修改寄存器”，万一中间某条指令发生异常（比如缺页、除零）或者前面的分支预测错了，后面的指令已经把寄存器改掉了，现场就彻底乱了（即**非精确异常 Imprecise Exception**）。这正是后面引入 **ROB（Reorder Buffer，重排序缓冲区）** 把“完成”改成**顺序提交（In-order Commit）**的原因。

#### 5.1.2 Data Hazards

在简单顺序流水线里，我们主要只用防备 **RAW（真相关）**，**WAR 和 WAW 几乎不会发生**，因为指令流队列按照规矩排队读、排队写。

但一旦允许“超车乱序”，**WAR (Anti-dependence)** 和 **WAW (Anti-dependence)** 就会瞬间变成致命的 Bug。

观察如下指令流队列：

![alt text](assets/image-19.webp)

除了三处 True Dependence：

* `F0`: `1. DIV.D` $\rightarrow$ `2. ADD.D`
* `F6`: `2. ADD.D` $\rightarrow$ `3. S.D`
* `F8`: `4. SUB.D` $\rightarrow$ `5. MUL.D`

还隐藏着 **3 个由“寄存器名字不够用/重复使用”导致的假依赖（Name Dependences）**：

1. **Anti-dependence (`F8`)（WAR）**：`2. ADD.D` 要读旧 `F8`，`4. SUB.D` 要写新 `F8`。如果 `4. SUB.D` 趁着 `2. ADD.D` 还在等 `F0` 时超车算完并覆盖了 `F8`，那 `2. ADD.D` 之后读到的 `F8` 就错了！
2. **Anti-dependence (`F6`)（WAR）**：`3. S.D` 要读 `2. ADD.D` 算出的 `F6`，`5. MUL.D` 要写新 `F6`。如果 `5. MUL.D` 跑在 `3. S.D` 前面覆盖了 `F6`，存入内存的数据就错了！
3. **Name dependence (`F6`)（WAW）**：`2. ADD.D` 和 `5. MUL.D` 都要写 `F6`。按程序顺序，最终 `F6` 里应该留的是 `5. MUL.D` 的结果。但如果 `5. MUL.D` 比 `2. ADD.D` 先算完先写，`2. ADD.D` 后来再写一次，就会把正确结果覆盖掉！

但是事实上，它们之间并没有存在真正的数据依赖关系，只是**因为它们读/写的寄存器刚好是同一个名字**——只要我们换成其他寄存器名字分隔开就好了。

这就是**寄存器重命名（Register Renaming）**的核心思想：**把 WAR 和 WAW 的假依赖消灭掉，让指令流里只剩下真正的 RAW 真依赖**。

上图下半部分就是施加了寄存器重命名之后的指令流队列，结果便是：

* 所有的 WAR 和 WAW **全部灰飞烟灭**！
* 整个代码块分裂成了两条互不干扰的纯数据流：`DIV.D -> ADD.D -> S.D` 和 `SUB.D -> MUL.D`，后者 `SUB.D -> MUL.D` 可以完全不管前面慢吞吞的 `DIV.D` 直接发射执行！

> 在之前的 Software Scheduling 里，重命名是由 Compiler 在展开循环时**手动改名字**（`F0/F4 -> F6/F8`）实现的。而在 Dynamic Scheduling 里，这由**硬件在运行时自动完成**，哪怕遇到静态编译解决不了的分支、无需重新编译旧二进制程序也能生效！

### 5.2 Tomasulo Algorithm Microarchitecture

#### 5.2.1 Hardware Microarchitecture

观察如下硬件架构图：

![alt text](assets/image-20.webp)

各硬件单元的定位与互连关系如下：

##### ① Instruction Queue & Buses

* **Instruction Queue（指令队列，FIFO）**：接收来自取指单元（Instruction Unit）已取指/初步译码的指令，严格保持 **程序顺序（In-order）** 先进先出。它取代了简单流水线中单一的 `IF/ID` 流水线寄存器，将前端取指与后端发射解耦。
* **分流路径**：
    * **Load/Store 操作** $\rightarrow$ 送往 **Address Unit（地址计算单元）**，随后进入 **Load Buffers** 或 **Store Buffers**。
    * **Floating-point 操作** $\rightarrow$ 通过 **Operation Bus（操作总线）** 送往对应功能单元前端的 **Reservation Stations（保留站）**。

##### ② FP Registers & Operand Buses

* **FP Registers**：即体系结构浮点寄存器堆，其内部/旁侧附带了 **Register Status 表（`Qi` 字段）**。
* **Operand Buses（操作数总线）**：将 FP Registers 中当前有效的数据读出，送往：
    1. 各个 **Reservation Stations**（作为算术指令的**源操作数**）；
    2. **Store Buffers**（作为 `S.D` 指令待写入内存的**源数据**）。

##### ③ Reservation Stations & Load/Store Buffers

* **Reservation Stations**：
    * 分别挂载在 **FP Adders**（图中 3 个槽位：`Add1, Add2, Add3`）和 **FP Multipliers**（图中 2 个槽位：`Mult1, Mult2`，同时处理乘除法）之前。
    * **核心作用**：作为指令等待操作数就绪的“暂存与**监听缓冲区**”，同时其自身编号（Tag）在硬件上充当了**隐式重命名寄存器**。
* **Address Unit、Load Buffers 与 Store Buffers**：
    * **Address Unit**：负责计算访存指令的有效地址（`Base Reg + Immediate Offset`）。
    * **Load Buffers / Store Buffers**：本质上是 **Memory Unit 专用的保留站**。
        * **Load Buffers**：保存待执行读内存操作的有效地址，从 Memory Unit 读出数据后直接**输出到 CDB**。
        * **Store Buffers**：需要保存两项信息——**有效地址**（来自 Address Unit）和**待写入的数据**（若发射时已就绪，来自 Operand Buses；若未就绪，则监听 CDB 捕获）。就绪后直接向 Memory Unit 的 `Address` 和 `Data` 端口发起写请求。

##### ④ Functional Units & Common Data Bus (CDB)

* **Functional Units（功能单元）**：包括 `Memory unit`、`FP adders`、`FP multipliers`。它们在内部可以是**多周期流水化**的，也可以是**非流水化**的，彼此**独立并行**工作。
* **Common Data Bus（公共数据总线，图中下红框）**：
    * **信号源（驱动端）**：连接 `Memory unit`（仅 **Load** 结果）、`FP adders`、`FP multipliers` 的输出端口。
        
        > **Store 操作不产生寄存器结果，因此 Store Buffers 不连接至 CDB 输出端**。

    * **信号宿（接收端，三大去向）**：CDB 采用单周期广播机制，同时连回三个位置：
        1. **FP Registers**：更新对应的**体系结构寄存器**；
        2. **Reservation Stations**：唤醒正在等待该结果的**后续算术指令**；
        3. **Store Buffers**：唤醒正在等待该数据写入内存的 **Store** 指令。

> *(注：传统基础模型假设只有一条 CDB，若同一周期有多个功能单元同时计算完成，必须通过总线仲裁机制决定谁先占用 CDB，其余单元延迟一周期写回。)*

---

#### 5.2.2 Symbol "Protocol"

Tomasulo 算法的所有控制逻辑完全依赖以下两张硬件表的字段维护：

##### ① Reservation Station 字段

* **`Busy`**：1-bit 状态位，表示该保留站槽位当前是否被一条**尚未完成**（Write Result 未完成）的指令占用。
* **`Op`**：该保留站内指令需要执行的操作码（如 `ADD`, `SUB`, `MULT`, `DIV`, `Load`, `Store`）。
* **`Vj, Vk`**：两个源操作数的**实际数值（Value）**。
* **`Qj, Qk`**：两个源操作数的**来源标签（Tag）**，即将会产生该操作数的保留站或 Load Buffer 的编号（如 `Mult1`, `Load2`）。
    * **互斥不变量**：对于任意一个源操作数（$j$ 或 $k$），**`V` 字段和 `Q` 字段有且仅有一个有效**。也就是说：
        * 当操作数**已就绪**（或该指令不需要第二个操作数）时，`Q = 0` 无效，有效值存放在 `V` 中；
        * 当操作数尚**未产生**时，`V` 无效，`Q` 存放生产者**保留站的 Tag**。
* **`A`**：专门用于 Load / Store 缓冲器的地址字段。指令发射时暂存指令中的立即数偏移量；经过 Address Unit 计算后，更新为**有效地址**。

##### ② Register File Status（寄存器状态表）

* **`Qi`**：每个体系结构浮点寄存器（`F0, F2, ..., F30`）均对应一个 `Qi` 字段。
    * 若 `Qi[Fx] != 0`：表示当前流水线中有一条尚未写回结果的指令将会修改 `Fx`，且产生最新结果的保留站编号为 `Qi[Fx]`；此时寄存器堆中 `Fx` 存放的是**过期旧值**，后续指令不可直接读取。
    * 若 `Qi[Fx] == 0`（表中留空）：表示当前**没有 in-flight 的指令**会写 `Fx`，寄存器堆中的数值即是**最新有效值**。

---

#### 5.2.3 "Issue" → "Execute" → "Write Result" Control Flow

Tomasulo 将指令生命周期严格划分为 **Issue $\rightarrow$ Execute $\rightarrow$ Write Result** 三个阶段：

##### ① Issue（发射阶段：严格按程序顺序）

从 **Instruction Queue 队头取出下一条指令**。进行如下操作：

* **结构冒险检测**：检查对应类型功能单元的 Reserve Station**s** (or Load/Store Buffer) 是否存在 `Busy == No` 的 **Reserve Station (RS)**。
    * 若已满，发生**结构冒险**，暂停发射，**阻塞**队列后续指令。
    * 若有空闲槽位，见下：
* **分配保留站与硬件重命名**（设分配到的 **RS 编号为 $r$**，$r$ 是一个**单独 RS 的编号**，并非 Reserve Stations 整体编号）：
    1. 置 `Busy[r] = Yes`，写入 `Op[r]`。
    2. **读取源操作数或依赖标签**：对源寄存器 $S_1, S_2$ 查询 `Qi` 表：
        * 若 `Qi[S_1/2] == 0`：说明 RF 中数据**已是最新**，直接从 FP Registers 读取实际数值写入 `Vj[r]`，置 `Qj[r] = 0`。
        * 若 `Qi[S_1/2] != 0`：说明 RF 中数据**不是最新**，直接**将标签复制给保留站**，即 `Qj[r] = Qi[S_1/2]`（**动态重命名建立联系**）。
    3. **更新目的寄存器状态（WAW 消除的关键）**：对目的寄存器 $D$，令 `Qi[D] = r`。
        * 硬件电路上必须先完成步骤 2 读取源操作数的 `Qi`，再执行步骤 3 覆盖目的寄存器的 `Qi`，以正确处理如 `ADD.D F0, F0, F2` 这类源与目的寄存器相同的指令。
        * 如果写 `Qi[D]` 时发现 `Qi[D] != 0`，**直接覆盖**——这里是**无条件写，避免出现 `WAW` 假依赖**。
    4. **Load/Store 特殊处理**：将偏移量存入 `A[r]`。对于 Store 指令，同时按上述规则检查待存储数据寄存器的 `Qi` 并写入其值或标签。

##### ② Execute（执行阶段—乱序数据流驱动）

* **操作数监听与就绪**：所有仍在等待操作数的保留站（`Qj != 0` 或 `Qk != 0`）**持续监听 CDB**。一旦**检测到** CDB 广播的 Tag 与自身的 `Qj` 或 `Qk` 匹配，立即将 CDB 上的数据锁存进 `Vj` 或 `Vk`，并将对应的 `Qj` 或 `Qk` 清零。
* **发起执行**：当**检测到**某个保留站满足 `Qj == 0` 且 `Qk == 0`（且对应的功能单元空闲）时，向功能单元发起执行。

**基础 Tomasulo 的两项严格执行约束**：

1. **访存保序约束**：与寄存器不同，内存地址在 Issue 阶段尚未知晓，因此不能仅靠保留站标签解决内存数据冒险。
    * Load/Store 第一步先通过 Address Unit 计算出有效地址并存入 `A`。
    * **内存消歧规则**：一条 Load 在进入 Memory Unit 读数据前，必须确保所有**在程序顺序上早于它**且仍处于活跃状态的 Store 已经算完有效地址，且**没有地址冲突**（否则需等待该 Store 完成后才能读，防止内存 RAW 冒险）。同理，一条 Store 必须等早于它的同地址 Load/Store 全部完成后才能写内存（防止内存 WAR/WAW 冒险）。
2. **分支控制边界约束**：
    * **原因**：在**无 ROB** 的基础 Tomasulo 架构中，指令执行完毕后直接修改体系结构寄存器和内存，**没有任何回滚撤销机制**。因此，基础 Tomasulo 允许分支之后的指令提前 **Issue** 进保留站等待，但**严禁它们在先前的分支指令彻底解析完成前启动执行（Initiate Execution）**。否则一旦执行了错误指令，无法回滚将导致错误。后续引入 ROB 后，这一性能瓶颈将被打破。

##### 3. Write Result（写回阶段—广播唤醒与状态清理）

当功能单元（或 Load Buffer）计算完成并仲裁获得 **CDB** 使用权后，立即将二元组 `(Tag = r, Value = Result)` 广播到 CDB 上：

1. **更新等待中的保留站与 Store Buffer**：所有 `Qj == r`、`Qk == r` 的保留站及等待 `r` 的 Store Buffer 同步捕获 `Result` 并清除对应 `Q` 标签。
2. **条件性更新寄存器堆（彻底解决 WAW）**：FP Registers 检查所有寄存器的 `Qi` 字段。**仅当 `Qi[Fx] == r` 时**，才将 `Result` 写入 `Fx` 并将 `Qi[Fx]` 清零。
    * *为什么这能安全解决 WAW？* 假设指令 A（位于 `r1`）和更晚的指令 B（位于 `r2`）都要写 `F6`，此时 `Qi[F6]` 早已被指令 B 覆盖成了 `r2`。如果指令 A 比指令 B 晚完成并广播 `(r1, Result_A)`，寄存器堆发现 `Qi[F6] == r2 != r1`，会**直接忽略指令 A 对 `F6` 的写操作**，从而保证 `F6` 不会被老指令的迟到写回覆盖！同时，真正依赖指令 A 结果的中间指令早就在 Issue 时复制了 `r1` 标签，依然能正常**从 CDB 拿到 `Result_A`**。
3. **释放保留站 / Store Buffer**：置 `Busy[r] = No`。


---

#### 5.2.4 状态快照实例验证

我们可以直接用上面梳理的规则，检验下图给出的的运行瞬间快照表：

![alt text](assets/image-21.webp)

* `L.D F6, 32(R2)`：已完成 `Write Result`，因此其占用的 `Load1` 已被释放（`Busy = No`）。它的数据 `Mem[32 + Regs[R2]]` 已经通过 CDB 广播送入了 `Add1` 的 `Vk` 和 `Mult2` 的 `Vk`。
* `L.D F2, 44(R3)`：已算出有效地址 `A = 44 + Regs[R3]`，正在 Memory Unit 中执行读取（`Load2: Busy = Yes`）。
* `MUL.D F0, F2, F4`：占据 `Mult1`，已读取寄存器 `F4` 放入 `Vk`，因 `F2` 尚未就绪（`Qi[F2] = Load2`），故 `Qj = Load2`；同时将寄存器状态 `Qi[F0]` 更新为 `Mult1`。
* `SUB.D F8, F2, F6`：占据 `Add1`，在 `F6` **被后续指令改写前已提前拿到** `L.D F6` 广播的值放入 `Vk`，`Qj = Load2`；更新 `Qi[F8] = Add1`。
* `DIV.D F10, F0, F6`：占据 `Mult2`，等待 `MUL.D` 产生 `F0`（`Qj = Mult1`），同时已拿到 `F6` 放入 `Vk`；更新 `Qi[F10] = Mult2`。
* `ADD.D F6, F8, F2`：占据 `Add2`，两个操作数均未就绪（`Qj = Add1`, `Qk = Load2`）；更新 `Qi[F6] = Add2`。

**WAR/WAW 消除验证**：注意此时 `Qi[F6]` 已经指向 `Add2`，但 `SUB.D` 和 `DIV.D` 在 `Add1`/`Mult2` 中**早已安全持有旧 `F6` 的真实数据**，后续 `ADD.D` 无论何时完成写回 `F6`，都**绝不会破坏前面指令的读取结果**。为什么能够做到这种消除而不像简单流水线那样存在**千丝万缕的耦合**？本质就是这里多了 Reserve Station 中实打实的寄存器资源用来存旧数据，起到一个缓冲和“**隐式寄存器重命名**”的作用。

我们再来看个例子，分析一下 WAW 是怎么在不知者不觉间就没了的：

考虑如下指令流：

```assembly
I0: MUL.D F5, F4, F3
I1: MUL.D F5, F3, F2
I2: ADD.D F8, F5, F9
```

- **Q1**: `I0` 的 Issue 阶段往 `Qi[F5]` 写什么？
    - `I0` 往 `Qi[F5]` 中写入的是它所分配到的**全局唯一保留站槽位编号**，例如 **`Mult1`**。
- **Q2**: `I1` 的 Issue 阶段发现 `Qi[F5]` 不为 0，已经是 `Mult1`，还会继续往里写吗？
    - **答案是：不仅要继续写，而且是“无条件直接覆盖写入 `Mult2`”，绝不因为 WAW 而停顿！**

让我们严谨验证为什么“直接覆盖”在**任何乱序完成顺序**下都是 100% 正确的：

1. **首先，为什么必须覆盖？**
    - `Qi[F5]` 的物理语义是：**“按当前已发射的程序顺序，最后一条将会写 `F5` 的 in-flight 指令是谁”**。从 `I1` 发射这一刻起，后面紧接着发射的 `I2`（需要读 `F5`）必须拿到 `I1` 的结果，而不是 `I0` 的结果。所以 `Qi[F5]` 必须更新为 **`Mult2`**。
2. **其次，覆盖会不会破坏夹在 `I0` 和 `I1` 之间的指令？**
    - 假设在 `I0` 和 `I1` 之间其实还有一条读 `F5` 的指令 `I0.5`：由于 **Issue 阶段是严格按程序顺序进行的**，`I0.5` 一定早在 `I1` 之前就完成了 Issue，它早已经把 **CDB 上的 `Mult2`** 复制进了自己的 `Qj/Qk` 里。因此 `I1` 后来覆盖 `Qi[F5]`，根本不会影响 `I0.5` 的数据依赖！
3. **最后，当 `I0` 和 `I1` 乱序完成时，`F5` 寄存器里的值会不会乱？**
    - 我们来验证两种写回顺序：
    * **情况 A：`I1` 比 `I0` 先算完（乱序完成，发生了 WAW 潜在威胁）**
        1. `I1` 先广播 `(Mult2, Val_1)`：寄存器堆检查 `Qi[F5] == Mult2`（匹配！），将 `Val_1` 写入 `F5`，并将 `Qi[F5]` 清零（`0`）。
        2. `I0` 后广播 `(Mult1, Val_0)`：寄存器堆检查 `Qi[F5]`，发现当前是 `0`（不等于 `Mult1`！），**直接丢弃/禁止对 `F5` 的写使能**！最终 `F5` 保留了正确的 `Val_1`。
    * **情况 B：`I0` 比 `I1` 先算完（正常顺序完成）**
        1. `I0` 先广播 `(Mult1, Val_0)`：寄存器堆检查 `Qi[F5]`，发现当前是 `Mult2`（不等于 `Mult1`！），**同样禁止写入 `F5`**，`Qi[F5]` 保持 `Mult2` 不变。若中间有 `I0.5` 在等 `Mult1`，它会直接**从 CDB 拿走 `Val_0`**，根本无需经过寄存器堆！
        2. `I1` 后广播 `(Mult2, Val_1)`：寄存器堆检查 `Qi[F5] == Mult2`（匹配！），将 `Val_1` 写入 `F5`，并将 `Qi[F5]` 清零。

> **RTL 电路级补充细节**：如果 `I1` 的源操作数里自己也用到了 `F5`（例如 `MUL.D F5, F5, F2`）怎么办？
> 在同步数字电路中，`Qi[F5]` 是由时钟边沿触发的寄存器（Flip-Flop）。在 `I1` 的 Issue 周期内，读取 `Qi[F5]` 送往 `Mult2.Qj` 连的是寄存器**当前 Q 端输出**（即旧值 `Mult1`），而写入新值 `Mult2` 连的是寄存器 **D 端输入**，直到该周期结束的**下一个时钟上升沿才锁存生效**。因此在同一个周期内“先读后覆写”在硬件上天然无冲突。

### 5.3 Tomasulo Algorithm Example

假设不同指令的 EXE 执行周期数满足下表：

| 指令类型 | EXE 执行周期数 |
| --- | --- |
| Load | 2 |
| ADD | 2 |
| SUB | 2 |
| MUL | 10 |
| DIV | 40 |

<iframe src="./viewer/tomasulo-example/index.html" title="Tomasulo 算法逐 Cycle 示例" loading="lazy" style="display: block; width: 100%; aspect-ratio: 1288 / 1000; border: 0;"></iframe>

> [在独立页面查看](viewer/tomasulo-example/index.html){ target="_blank" rel="noopener" }

### 5.4 Hardware-Based Speculation and ROB

> 这一部分是现代超标量乱序处理器（Out-of-Order Superscalar）架构设计的核心转折点：它把的 Dynamic Branch Prediction 和 Tomasulo 融合在了一起，形成了现代 CPU 后端微架构的完全体——基于硬件投机的乱序执行、顺序提交微架构（OOO Execution, In-order Commit）。


#### 5.4.1 Shortcomings of Tomasulo without Speculation

在上一节我们介绍的**基础版 Tomasulo 算法**中，指令一旦在 `Write Result` 阶段广播到 CDB，就会**直接修改体系结构寄存器堆**，Store 指令也会直接写入 **Memory Unit**。

这种“乱序完成并直接修改体系结构状态”的机制，在微架构上存在两个无法回避的结构性缺陷：

1. **跨 Basic Block 的 ILP 被控制冒险死死锁住**
    由于没有状态回滚机制，基础 Tomasulo **不允许越过未解析的分支去执行指令**。也就是说一旦遇到分支指令，必须**等待分支指令解析完毕，确定出跳转地址后，才能继续执行后续指令**。然而在真实程序中，平均每 **4~7 条指令**就会遇到一个条件分支。如果每次遇到分支都要卡住后续所有指令的执行，直到分支计算完才能启动，那么再强大的 RS 和 FU 也会长期处于空闲状态，挖掘出的 ILP 非常有限。
2. **乱序完成导致 Imprecise Exceptions**
    即使不考虑分支，假设第 1 条慢指令 `DIV.D` 在第 20 周期才触发“除零异常”或“缺页异常”，而排在它后面的第 2 条快指令 `ADD.D` 在第 5 周期就已经算完并把结果写进了 `F0`。当第 20 周期处理器停下来处理异常时，体系结构状态已经包含了“本不该被执行的第 2 条指令”的副作用，**操作系统无法恢复现场并重入执行**。

那么什么是 Hardware-Based Speculation？核心就是：

**Dynamic Branch Prediction** $+$ **Dynamic Scheduling** $->$ **Speculation**。

它的核心思想是：

1. 不仅**越过未解析**的分支去取指和 Issue，而且直接沿着预测路径投机地启动执行（Speculative Execution）甚至算出结果；
2. 但**严禁**在分支**被证实预测正确之前**，对体系结构状态做任何**不可撤销的修改**（Irrevocable actions，即写寄存器、写内存、触发异常）。

为此，必须在指令生命周期的最后强行拆出第 4 个阶段——**`Commit（提交）`**：

1. **执行可以乱序（OOO execution）**，算出结果后先存放在一个临时硬件缓冲中；
2. **提交必须严格按程序顺序（In-order commit）**：只有当指令排在程序最前端（所有**更早的分支均已解析且预测正确、更早的指令均无异常**）时，才允许它把结果正式提交到寄存器或内存。如果预测错了，只需**清空临时缓冲里这条分支之后的所有 Speculation 结果**并重启取指即可。


#### 5.4.2 Reorder Buffer (ROB)

**Reorder Buffer（ROB，重排缓冲）** 是实现上述 "OoO Execution, In-order Commit" 或者说 Speculation Execution 的核心硬件单元。

ROB 本质上是一个**按程序顺序（FIFO）分配与释放的硬件环形队列**：每条指令在 `Issue` 阶段按顺序进入 ROB 队尾，在 `Commit` 阶段从 ROB 队头按顺序退出。

在微架构中，ROB 同时承担两项核心职责：

1. **秩序维持与状态隔离缓冲**：隔离“执行完成（`Write Result`）”与“架构状态更新（`Commit`）”，支撑分支预测失败的**快速 Flush 回滚**，以及**精确异常的顺序触发**。
2. **临时寄存器重命名载体与操作数供应商**：
   * 在基础 Tomasulo 中，由保留站（RS）充当重命名载体，RS 必须一直占用到写回为止。
   * 引入 ROB 后，指令在 `Write Result` 阶段就把结果写进自己对应的 **ROB 表项**，**RS 在此时即可立即释放**供新指令复用！而在 "Write Result" → "Commit" 这段时间窗口内，该指令的结果尚未进入体系结构寄存器，因此 **ROB 必须取代 RS，充当这期间新发射指令的操作数供应商**。

**ROB Entry** 的四大核心字段如下：

1. **`Instruction type`**：标明该指令是 `Branch`、`Store`还是 `Register`（ALU 运算或 Load）。
2. **`Destination`**：
    * 对于 `Register` 类型：存放目的**体系结构寄存器编号**（如 `F0`, `F6`）；
    * 对于 `Store` 类型：存放计算出的**有效内存地址**；
    * 对于 `Branch` 类型：通常不用（或辅助记录跳转信息）。
3. **`Value`（结果值）**：存放指令执行完成后的输出结果，直到 Commit 阶段才从这里搬运到寄存器或内存：
    * 对于 `Register` 指令是计算/Load 值；
    * 对于 `Store` 指令是待写入内存的数据；
    * 对于 `Branch` 指令可用于记录分支判定结果
4. **`Ready`**：标识该指令是否已经完成执行且其 `Value` 已就绪。只有当 ROB 队头表项的 `Ready == Yes` 时，才允许进行 `Commit`。



#### 5.4.3 Tomasulo + ROB Microarchitecture

如下是增加了 ROB 后的 Tomasulo microarchitecture 示意图：

![alt text](assets/image-22.webp)

##### ① `Reorder Buffer` 串联在 CDB 与 `FP Registers` 之间

* **基础 Tomasulo**：CDB 广播线直接连回 `FP Registers` 写入口。
* **Tomasulo + ROB**：CDB 广播线**不再直连 `FP Registers`**，而是改接到右上角的 **`Reorder Buffer`**。

**Commit 通路**：`Reorder Buffer` 下方引出 **`Reg #`（来自 `Destination` 字段）** 和 **`Data`（来自 `Value` 字段）** 两条总线，接入 `FP Registers`。只有当队头指令 Commit 时，ROB 才驱动这两条总线正式改写 `FP Registers`。

**Issue 分配通路**：`From instruction unit` 在将指令发往 RS / Address Unit 的同时，必须同步向 `Reorder Buffer` 队尾分配一个表项。

---

##### ② 重命名 Tag 体系切换 & 操作数双源读取

观察图中 `Operand buses` 的源头，以及 `Reorder Buffer` 向下延伸至保留站和 Load/Store 的红色指示通路：

* **Tag 体系切换**：现在寄存器状态表 `Qi[Fx]`、以及保留站里的 `Qj / Qk` 所存放的标签，**不再是保留站编号（如 `Mult1`），而是生产者指令对应的 `ROB 表项编号`（如 `#1, #2, ...`）**！每个保留站内部也增加了一个 `Dest` 字段，用来记住自己算完后要把结果广播给哪个 ROB 编号。
* **Issue 阶段操作数读取的三种情况**：当新指令在 Issue 阶段读取源操作数 `Fx` 时，先查询 `Qi[Fx]`（现指向 ROB 编号 `b`）：
    1. **情况 A（无 in-flight 写者，`Qi[Fx]` 为空）**：直接从 **`FP Registers`** 经 `Operand buses` 读取已提交的稳定值存入 `Vj/Vk`。
    2. **情况 B（in-flight 但已算完，`Qi[Fx] = b` 且 `ROB[b].Ready == Yes`）**：说明生产者已经完成了 `Write Result` 但还没到 `Commit`！此时直接由 **`Reorder Buffer`** 将 `ROB[b].Value` 送到 `Operand buses` 上（图中红色箭头所指通路），写入新指令的 `Vj/Vk`，并置 `Qj/Qk = 0`。
    3. **情况 C（仍在执行未算完，`Qi[Fx] = b` 且 `ROB[b].Ready == No`）**：将 ROB 标签 `b` 写入新指令保留站的 `Qj/Qk`，等待 CDB 广播 `(ROB_tag = b, Value)`。

Issue 阶段，指令随便读取操作数，即便它看到了：

- `Qi[Fx] =b`，`ROB[b].Ready = Yes`，即生产者已经算完了结果，但还没 Commit；
- 该指令属于的分支实际上是错的，但是结果已经出来了

也无妨，捅破了天也没关系，因为这些结果只是位于 ROB 中，还没有执行 Commit，到时候只要正确冲刷掉就行。

---

##### ③`Store Buffers` 被撤销并入 `ROB`

基本 Tomasulo 微架构中原本并排的 `Store buffers` 和 `Load buffers`，现在**只剩下了 `Load buffers`**，`Store buffers` 完全消失了。

**为什么要合并？** 因为ROB 表项天然拥有 `Destination` 和 `Value` 字段，功能上**完全覆盖了原 Store Buffer**，若再保留独立 Store Buffer 属于硬件冗余（且难以和 ROB 队头同步保序）。

这里我们不妨理一理 **Store 指令的数据通路**：

1. **地址流**：`Instruction queue` $\rightarrow$ `Address unit` 计算出有效地址 $\rightarrow$ ，并且写入 `Reorder buffer` 对应表项的 `Destination` 字段。
2. **数据流**：
    * 在 Issue 时，从 RF 或 ROB 进入 ROB Entry
    * 或在 EXE 期间，监听 **CDB** 直接写入 ROB Entry
3. **Commit 写内存流**：当该 Store 指令到达 ROB 队头且**地址与数据均就绪**时，ROB 将 `address` 与 `data` 直接送入 `Memory unit` 完成最终写内存操作。

---

> 注：
> 
> - *Load 指令依然保留在 `Load buffers` 中，地址由 `Address unit` 送入 `Load buffers`，从 `Memory unit` 读出 `Load data` 后送往 `CDB`，再写入 `ROB` 等待 Commit；*
> - *同时，为了防止内存 RAW 冒险，Load 在执行前仍需检查 ROB 中所有排在它之前的 Store 表项的 `Destination` 地址是否冲突。*

Tomasulo 集成 ROB 前后的微架构对比：

| 对比维度 | 基础 Tomasulo（无 ROB） | Tomasulo + ROB（Hardware Speculation） |
| :--- | :--- | :--- |
| **执行顺序** | 顺序发射 $\rightarrow$ 乱序执行 $\rightarrow$ **乱序完成** | 顺序发射 $\rightarrow$ 乱序执行 $\rightarrow$ **顺序提交** |
| **分支越界执行** | 禁止在先前分支解析前**启动执行** | 允许沿预测路径**完全执行并算出结果** |
| **异常模型** | **非精确异常** | **精确异常** |
| **重命名 Tag 来源** | 保留站编号（`Add1, Mult1, Load2`） | **ROB 表项编号**（`#1, #2, #3...`） |
| **保留站释放时机** | `Write Result`（写回 RF 后释放） | `Write Result`（写回 ROB 后释放） |
| **结果写回目的地** | CDB $\rightarrow$ `FP Registers` + RS + Store Buffer | CDB $\rightarrow$ **`ROB`** + RS |
| **Store 处理单元** | 独立的 `Store Buffers` | **合并入 `ROB`**，仅保留 `Load Buffers` |

---

#### 5.4.4 "Issue" → "Execute" → "Commit" Control Flow

引入 ROB 之后，Tomasulo 算法的指令生命周期由原来的 3 阶段正式扩展为 **4 阶段**：

**`In-order Issue` $\rightarrow$ `OoO Execute` $\rightarrow$ `Write Result` $\rightarrow$ `In-order Commit`**。

> 阅读如下的执行流程时，重点关注：
>
> - 消费者的操作数来源
> - 生产者的结果去向
> - R 型、Load、Store、Branch 四类指令的各阶段差异
> - 分支预测错误时的 Flush 机制

##### ① In-order Issue

我们省略取指前端（I-Cache + Branch Direction Preidiction + BTB），从 Issue 阶段开始讲起。

硬件从 Instruction Queue 队头**严格按程序顺序**取出一条指令，根据指令类型不同完成如下事务：

1. **普通 R 型指令（Base）**：必须同时满足两个条件才能发射，缺一不可：
    1. 对应功能单元有空闲的**保留站槽位 `r`**（`RS[r].Busy == No`）；
    2. **ROB 队尾有空闲表项 `b`**（`ROB[b].Busy == No`）。
    
    **填写 RS 和 ROB**：置 `RS[r].Busy = Yes`、`ROB[b].Busy = Yes`，并在 `ROB[b]` 中写入 `Type = Register`、`Dest = 目的寄存器号 rd`、`Ready = No`；同时在保留站内记录 **`RS[r].Dest = b`**，记住自己将来要向哪个 ROB 表项汇报结果。

    **隐式寄存器重命名**：在读取完所有源操作数状态后，更新寄存器状态表 **`Qi[rd] = b`**，指向自己的 ROB 编号 `b`。

2. **Load 指令**：同 R 型，需要有空闲的 **Load Buffer 槽位 `l`** 和 **ROB 表项 `b`**。`ROB[b]` 记录 `Type = Register`、`Dest = 目的寄存器号 rt`、`Ready = No`。同时更新寄存器状态表 **`Qi[rd] = b`**，指向自己的 ROB 编号 `b`。
3. **Store 指令**：由于原 Store Buffers 已并入 ROB，发射时**只需检查 ROB 队尾有空闲表项 `b`**。`ROB[b]` 记录 `Type = Store`、`Ready = No`，此时 Address 与 Data 均待填充。
4. **Branch 指令**：需要分配 **ROB 表项 `b`**，以及分支保留站/分支队列槽位（视具体微架构而定）。`ROB[b]` 记录 `Type = Branch`、`Ready = No`，同时记录取指阶段预测的方向与目标地址以供后续核对。

> *注*：
> 
> * *分支指令的预测结果在取指前端已经完成获取，不是在 Issue 阶段获取的。*
> * *仅 R 型和 Load 指令会修改架构寄存器，更新 `Qi`。Store 和 Branch 指令不修改架构寄存器，也就不会更新 `Qi`。*

**操作数来源填写**单独见下方卡片：

!!! Attention "操作数来源"
    对于指令的每一个源寄存器 $S$:

    - R 型指令有两个源寄存器 $S_1, S_2$；
    - Load 只需基址整数寄存器；
    - Store 需要基址寄存器与待存数据寄存器 $F_{src}$；
    - Branch 需要比较源寄存器
    
    硬件首先查询寄存器状态表 **`Qi[S]`**：

    * **来源 1：RF（`Qi[S]` 为空）**：说明当前 ROB 中没有任何尚未提交的指令会修改 $S$。硬件直接从 `FP Registers[S]` 经 `Operand buses` 读出稳定值，写入 `RS[r].Vj/Vk`
        * 注：对于 Store 的待存数据，则写入 Store 对应的临时数据字段或 `ROB[b].Value`），置 `Q = 0`。
    * **来源 2：ROB（`Qi[S] = h`，且 `ROB[h].Ready == Yes`）**：说明较早的指令 `h` **已经完成了 `Write Result` 但尚未到达 `Commit`**，结果正停留在 ROB 里。硬件不读寄存器堆里的过时旧值，而是直接从 **`ROB[h].Value`** 经 `Operand buses` 读取最新结果，写入 `RS[r].Vj/Vk`，置 `Qj/Qk = 0`。
    * **来源 3：CDB 广播（`Qi[S] = h`，且 `ROB[h].Ready == No`）**：说明生产者指令 `h` 仍在执行中。硬件将 **ROB 编号 `h`** 写入 `RS[r].Qj/Qk`
        * 注：若为 Store 的数据未就绪，则在 ROB 表项或对应数据等待逻辑中记录等待标签 `h`，后续在 Execute 阶段监听 CDB。

---

##### ② OoO Execute

**核心变化**：与基础 Tomasulo 不同，**即使这条指令前面还有尚未解析完成的 Branch 指令，只要其操作数就绪，就允许立刻启动执行，即 Speculative Execution**。

1. **普通 R 型指令**
    1. **操作数唤醒**：若 `Qj != 0` 或 `Qk != 0`，保留站 `RS[r]` 持续监听 CDB。一旦捕获到匹配标签 `h` 的广播 `(Tag = h, Value)`，立即锁存至 `Vj/Vk` 并清零 `Qj/Qk`。这一事务需要一次时钟边沿触发。
    2. **运算执行**：当 `Qj == 0 && Qk == 0` 且对应功能单元（FP Adder / Multiplier）空闲时，启动运算（需若干周期）。这一事务同样需要一次时钟边沿触发。
2. **Load 指令**
    1. **地址计算**：当基址寄存器就绪后，通过 **Address Unit** 计算有效地址 `EA = Base + Imm`，存入 **`LoadBuffer[l].A`**。
    2. **内存消歧与读内存**：在向 Memory Unit 发起读请求之前，硬件必须扫描 **ROB 中所有排在 `b` 之前（即程序顺序更早）的活跃 Store 表项**：
        * **有冲突（RAW）**：若存在任何更早的 Store **尚未算出有效地址**，或者其有效地址 **`ROB[earlier].Dest == LoadBuffer[l].A`**：Load 必须等待！若该更早的 Store 不仅地址匹配且待存数据已就绪，硬件也可直接将 `ROB[earlier].Value` 旁路转发给 Load。
        * **无冲突**：向 Memory Unit 发送 `Mem[EA]` 读请求。
3. **Store 指令（仅地址计算，绝不写内存！）**
    * 当基址寄存器就绪后，通过 **Address Unit** 计算有效地址 `EA = Base + Imm`，写入 **`ROB[b].Dest`**。
    * **关键区别**：Store 在 Execute 阶段**绝不能向 Memory Unit 发起请求**！因为此时 Store 可能**处于预测错误的分支路径上，写内存属于不可撤销操作**，必须推迟到 Commit 阶段。而 Load 指令可以在 EXE 阶段正常发起请求，因为有 ROB 保护。
4. **Branch 指令**
    1. **前端预测（Fetch / Issue 阶段完成）**：当取指单元遇到分支指令时，**Branch Direction Predictor（如 TAGE/BHT）** 预测跳转方向，**BTB** 提供预测的目标 PC，**RAS** 处理函数返回地址。流水线不停顿，直接沿着预测 PC 继续取指，并将后续指令送入 Instruction Queue 与 ROB。
    2. **后端执行解析（Execute 阶段完成）**：在 Branch 的操作数就绪后，执行单元计算真实的分支条件（Taken / Not Taken）和真实的跳转目标地址，并与取指时记录的预测结果比对，得出 **`Predicted Correct`（预测命中）** 或 **`Mispredicted`（预测错误）** 结论。

---

##### ③ Write Result

当功能单元或 Load Buffer 计算完成后，进入 Write Result 阶段。这里写的是 ROB。

1. **普通 R 型指令 & Load 指令**：
    1. 仲裁获得 **CDB** 使用权，在 CDB 上广播二元组：**`(ROB_Tag = b, Value = Result)`**。
       * **写入目标 1 — ROB**：`ROB[b].Value <= Result`，置 **`ROB[b].Ready <= Yes`**。（若有异常发生，仅在 `ROB[b]` 中标记异常标志位）
       * **写入目标 2 — 监听中的 RS 与 Store**：所有 `Qj == b` 或 `Qk == b` 的RS，以及正在等待标签 `b` 的 ROB 中 Store Entry，同步捕获 `Result`。
    2. **立即释放保留站 / Load Buffer**：置 `RS[r].Busy = No` 或 `LoadBuffer[l].Busy = No`。此时结果已经**安全转移到 ROB 中**。
2. **Store 指令**：
    * Store **不占用 CDB**。当其有效地址（`ROB[b].Dest`）和待写数据（`ROB[b].Value` 双双就绪时，置 **`ROB[b].Ready = Yes`**，**等待 Commit**。
* **Branch 指令**：
  * Branch **不通过 CDB 广播数值**。计算完成后直接更新 `ROB[b]` 的分支结果与**是否预测错误标志**，并置 **`ROB[b].Ready = Yes`**。

---

##### ④ In-oreder Commit

硬件持续监视 **ROB 队头指针 `head`** 所指向的指令 `ROB[head]`。只有当 **`ROB[head].Ready == Yes`** 时，才允许该指令提交（意味着排在它前面的一切指令都已安全提交，它不再是投机状态）。

**最高优先级：Precise Exeption 检查**
若 `ROB[head]` 带有异常标志，硬件**清空整个 ROB**，复位 `Qi` 表，保存 `ROB[head]` 的 PC 并跳转至操作系统异常处理程序——实现**精确异常**。

然后，才是分类提交逻辑:

1. **普通 R 型指令 & Load 指令**：
    1. 将 **`ROB[head].Value`** 正式写入 **`FP Registers[ROB[head].Dest]`**（对应图上的 `Reg #` 与 `Data` 端口）。
    2. **更新 `Qi` 状态表**：检查是否满足 **`Qi[rd] == head`**。
        * **若相等**：说明 ROB 中没有更年轻的指令要写同一个 `rd`，将 `Qi[rd]` 清零（`0`），表示最新值已落盘至 `FP Registers`。
        * **若不相等**：说明已有更年轻的指令把 `Qi[rd]` 改成了更年轻的 ROB 编号，因此**保持 `Qi[rd]` 不变**。
    3. 释放 `ROB[head]`（`Busy = No`），`head` 指针前移一格。
2. **Store 指令**：
    1. 将 **`ROB[head].Value`** 和 **`ROB[head].Dest`** 分别通过 `Store data` 和 `Store address` 端口送入 **`Memory Unit`**，**正式写入内存/D-Cache**。
    2. 释放 `ROB[head]`，`head` 指针前移。
3. **Branch 指令**：
    * **预测正确**：更新分支预测器（加固 BHT/TAGE 计数器），直接释放 `ROB[head]`，`head` 指针前移。
    * **预测错误（ROB Flush 策略）**：触发投机失败恢复！见下方

!!! Attention "分支预测错误的 ROB Flush"
    **标准策略（Commit-time Flush）**
    
    **时机**：等到预测错误的分支指令到达 **ROB 队头（`head`）准备 Commit 时**，才触发 Flush。此时分支之前的所有老指令早已全部 Commit 完毕，**`FP Registers` 里保存的正是该分支点 100% 精确的体系结构状态**！操作非常干净：
    
    1. 硬件粗暴地**清空整个 ROB、清空所有 RS、清空所有 Load Buffers、清空前端 Instruction Queue**；
    2. 同时将整个寄存器状态表 **`Qi` 全部清零**。因为没有任何老指令留在 ROB 里了，所有寄存器最新值都在 `FP Registers` 中，ROB 中的之前的值全是错误分支的值；
    3. 更新分支预测器/BTB，将取指 PC 重定向到**正确的分支目标地址**，重新开始取指发射。
    
    **缺点**：如果分支指令在 Execute 阶段第 5 周期就算错了，但它前面还有一条慢速 `DIV.D` 要第 30 周期才 Commit，**必须等这条 `DIV.D` 指令提交后，才能轮到分支指令 Commit**。硬件白白空等了 25 个周期才开始重启正确路径。

    ---

    **现代真实 OoO 处理器策略（Early Flush + Checkpoint）**

    **时机**：分支指令一在 **Execute 阶段** 发现预测错误，**不等到达 ROB 队头，立刻触发局部 Flush**！
    
    1. 保留 ROB 中排在该分支之前的老指令（`head` 到分支之间），仅把**分支之后（年轻于分支）的 ROB 表项、RS 槽位、Load Buffer 槽位及前端队列全部作废清空**；
    2. **关键难点——`Qi`（重命名映射表 RAT）不能直接清零**：因为此时分支前面还有老指令在 ROB 里没提交，如果清零 `Qi`，老指令的映射就丢了！为此，现代处理器在分支指令 **Issue** 时会顺手拍一张 `Qi` 表的**快照**，或从 ROB 尾部**逆向回滚修复** `Qi`。一旦发生 Early Flush，直接用该分支对应的快照覆盖恢复 `Qi` 表，并立即从正确 PC 重启取指。

---

##### Flow Summary

| 阶段 | 普通 R 型指令 | Load 指令 | Store 指令 | Branch 指令 |
| :--- | :--- | :--- | :--- | :--- |
| **1. Issue** | 占 RS + ROB；读 RF/ROB 或记 ROB Tag；改 `Qi[rd] = b` | 占 LoadBuf + ROB；读基址寄存器或记 Tag；改 `Qi[rt] = b` | **仅占 ROB**；读基址与待存数据或记 Tag；不改 `Qi` | 占 ROB 及分支槽位；读源操作数或记 Tag；记录预测结果 |
| **2. Execute** | 等 `Qj=Qk=0`，在 FP FU 中计算 | 算 EA 存 LoadBuf；**内存消歧**后读内存 | 算 EA 存入 **`ROB[b].Dest`**；**不写内存** | 比较源操作数，得出真实方向与目标，**判定是否命中** |
| **3. Write Result** | **CDB 广播 `(b, val)`** $\rightarrow$ 写 **`ROB[b].Value`** & 唤醒 RS/Store；**释放 RS**；| **CDB 广播 `(b, val)`** $\rightarrow$ 写 **`ROB[b].Value`** & 唤醒 RS/Store；**释放 LoadBuf**；| EA 与数据皆就绪后置 `ROB[b].Ready = Yes` | 记录预测正误标志，置 `ROB[b].Ready = Yes` |
| **4. Commit** | 写 `ROB.Value` $\rightarrow$ **`FP Regs[rd]`**；若 `Qi[rd]==head` 则清零 `Qi[rd]` | 写 `ROB.Value` $\rightarrow$ **`FP Regs[rt]`**；若 `Qi[rt]==head` 则清零 `Qi[rt]` | 写 `ROB.Value` $\rightarrow$ **`Memory[ROB.Dest]`** | 命中：直接释放；**错预测：Flush ROB/RS/Qi 并重定向 PC** |

#### 5.4.5 Tomasulo + ROB Example

本例采用 **8 项环形 ROB** 和 **Commit-time Flush**。每周期最多发射一条指令、通过 CDB 广播一个结果、提交一条指令。图中每一帧展示该 Cycle 结束时的状态，`#n` 表示 ROB 表项编号。

**指令流与初始状态：**

```asm
# 分支之前及分支本身
0x100: FMUL.D F0, F2, F4
0x104: MUL    X5, X6, X7
0x108: BNE    X5, X0, 0x140

# 预测路径
0x10C: FLD    F6, 0(X1)
0x110: FADD.D F8, F6, F2
0x114: FSD    F6, 8(X1)
0x118: FMUL.D F10, F0, F2
0x11C: FSUB.D F12, F6, F4
0x120: FLD    F14, 16(X1)   # 留在 Instruction Queue，未 Issue
0x124: FADD.D F16, F4, F2   # 留在 Instruction Queue，未 Issue

# 正确路径
0x140: FADD.D F10, F0, F2
0x144: FSD    F0, 8(X1)
0x148: FLD    F14, 8(X1)
0x14C: FADD.D F16, F14, F2
```

初始时，`X0 = 0`，`X1 = 0x200`，`X5 = 0`，`X6 = 2`，`X7 = 3`。浮点寄存器中，`F0 = 2`，`F2 = 3`，`F4 = 4`，`F6 = 1`，图中其余浮点寄存器初值为 `0`。内存初值为 `M[0x200] = 8`、`M[0x208] = 99`。

`BNE` 预测为 **Not Taken**，因此前端沿 `0x10C` 继续取指。分支依赖整数乘法产生的 `X5`。实际结果为 `X5 = 6`，因此分支 **Taken**，应跳转到 `0x140`。

**EXE 延迟：**

| 指令 | EXE 周期数 |
| --- | --- |
| `FMUL.D` | 10 |
| `MUL` | 6 |
| `FADD.D`、`FSUB.D` | 2 |
| `FLD` | 2 |
| `FSD` | 1 |
| `BNE` | 1 |

`EXE` 区间的起止 Cycle 均计入。

交互示例：

<iframe src="./viewer/tomasulo-rob-example/index.html" title="Tomasulo + ROB 逐 Cycle 示例" loading="lazy" style="display: block; width: 100%; aspect-ratio: 1400 / 1040; border: 0;"></iframe>

> [在独立页面查看](viewer/tomasulo-rob-example/index.html){ target="_blank" rel="noopener" }

!!! Note "关键帧分析"
    1. **Cycle 5–7: Register RAW 与 CDB 唤醒**
        - **Cycle 5** 发射的 `FADD.D` 发现 `Qi[F6] = #4`，而 Load 的 ROB 表项尚未就绪，因此记下 `Add1.Qj = #4`。
        - **Cycle 6** 发射的 Store 同样在 `Qdata` 记下 `#4`。
        - **Cycle 7**，Load 通过 CDB 广播 `(#4, 8)`，写入 `ROB[#4].Value`、释放 `Load1`，并同时填入 `Add1.Vj` 和 Store 的数据字段，清零两个等待标签。此时体系结构寄存器中的 `F6` 仍为 `1`。
    2. **Cycle 8–9: 直接从 ROB 取值，队头阻塞提交**
        - **Cycle 8** 发射 `FSUB.D` 时，`Qi[F6]` 仍指向 `#4`，但 `ROB[#4].Ready = Yes`，所以直接读出 `8`，填入 `Add2.Vj`，`Qj = 0`。此时 ROB 已满，`Head` 与 `Tail` 都是 `#1`，占用数为 `8/8`。
        - **Cycle 9**，整数乘法先广播 `(#2, 6)`，唤醒分支。队头的浮点乘法仍未就绪，故 `#2` 继续等待提交。
    3. **Cycle 10–14: 识别误预测，老指令按序提交**
        - 分支在 **Cycle 10** 用收到的 `X5 = 6` 判定实际跳转；
        - **Cycle 11** 将误预测结果记入 `ROB[#3]`。检测到误预测后，暂停新指令发射，已发射的指令继续执行。
        - **Cycle 12**，`#1` 和 `#8` 都等待 CDB，老指令 `#1` 先广播，`#8` 到 **Cycle 13** 才广播。最终，`#1` 与 `#2` 分别在 **Cycle 13**、**14** 将 `F0 = 12` 和 `X5 = 6` 提交到 RF，分支进入队头。
    4. **Cycle 15–16: Commit-time Flush 与重定向**
        - **Cycle 15**，队头分支触发 Flush。ROB、保留站、Load Buffers 和前端队列全部清空，仍在执行的 `Mul2` 被终止，`Qi` 归零。已提交的 `F0 = 12` 和 `X5 = 6` 保留，错路径 Store 的数据未提交，`M[0x208]` 仍为 `99`。前端重定向到 `0x140`。
        - **Cycle 16**，正确路径首条指令重新分配到 `ROB #1`。
    5. **Cycle 18–25: Memory RAW 与 Store-to-Load Forwarding**
        - **Cycle 18**，正确路径的 Store 得到地址 `0x208`
        - **Cycle 19** 将 `ROB[#2]` 标记为就绪，待存数据为 `12`。年轻的 Load 在 Cycle 19 算出同一地址，Cycle 20 从较老的 Store 表项转发取得 `12`，此时 `M[0x208]` 仍为 `99`。
        - **Cycle 21**，Store 提交后内存才更新为 `12`。同一周期，Load 广播 `(#3, 12)`，唤醒最后一条 `FADD.D`。
        - **Cycle 22**，Load 提交 `F14 = 12`，加法在 Cycle 25 提交 `F16 = 15`。

### 5.5 Summary

#### 5.5.1 Register WAW, WAR, RAW 的消除

——通过 **Tomasulo 算法**的**寄存器重命名机制**（核心硬件是 `Qi` Table 和 `RS`）消除。

概括来讲：**Tomasulo 算法本质上用更多的分布式寄存器池消除了寄存器数据冒险**。

!!! Example
    假设有如下指令序列：

    ```asm
    I0: MUL.D F5, F2, F4    ; RS / ROB 编号: Mult1
    I1: ADD.D F5, F3, F6    ; RS / ROB 编号: Add1
    I2: DIV.D F6, F7, F8    ; RS / ROB 编号: Div1
    I3: SUB.D F9, F6, F8    ; RS / ROB 编号: Add2
    ```

    数据依赖关系：

    - WAW: `I0 -> I1` (`F5`)
    - WAR: `I1 -> I2` (`F6`)
    - RAW: `I2 -> I3` (`F6`)

    1. **WAW: `I0 -> I1` (`F5`) 如何解决？**
        - 乘法指令 `I0` 通常晚于 `I1` 的 Issue 阶段给出结果，但是 `I1` 在 Issue 阶段发现：`Qi[F5] = Mult1`，**直接无视，覆写成：`Qi[F5] = Add1`**。因为 `I1` 指令**更加年轻**，它的结果**才是最终要写入** `F5` 的值。`I0` 的结果出来后，**发现 `Qi[F5] = Add1`，放弃写入**。
    2. **WAR: `I1 -> I2` (`F6`) 如何解决？**
        - `I1` 在 Issue 阶段根据 `Qi[F6]` **判定是直接从 RF 读还是监听 CDB**。
            - **如果是从 RF 读**，那么直接获取 `F6` 数据，此时 `I2` **甚至都还没 Issue**，不存在 WAR 危险。
            - **如果是从 CDB 监听**，**即使**我们假设 `I1` 写入的 `Qk` 标记的那条指令比 `I2` 更晚给出 `F6` 的结果也没关系，因为 `I1` **监听的是 **ROB 编号** 或者 **保留站编号**，而不是寄存器编号**。它必须跟 `Tag` 编号匹配后才会获取数据，而不是只看寄存器编号。因此，也不存在 WAR 危险。*“**我已经拿到新的指针了，你要写随便写，跟我没关系**”*。
    1. **RAW: `I2 -> I3` (`F6`) 如何解决？**
        - 触发指令 `I2` 通常晚于 `I3` 的 Issue 阶段给出结果，但是 `I3` 在 Issue 阶段发现：`Qi[F6] = Div1`，**直接监听 `Div1` 的 ROB 编号** **而不是胡乱读 `RF[F6]`**，等 `I2` 计算完成后通过 CDB 广播 `(Div1, F6)`，`I3` 才会获取到最新的 `F6` 值。因此，不存在 RAW 危险。

    **核心理解：只要经过了 Issue 阶段，指令保存的源数据指针就已经不再指向 RF 了，而是当时真正的源数据生产者**。

---

#### 5.5.2 Memory WAW, WAR, RAW 的消除

——通过 **ROB** 的**In-order Commit机制**消除。

概括来讲：**ROB 用严格的指令提交顺序约束约束内存操作**。

!!! Example
    假设有如下指令序列：

    ```asm
    I0: Store F2, 0(F5)     ; ROB 编号: ROB1
    I1: Store F3, 0(F5)     ; ROB 编号: ROB2
    I2: Load  F4, 0(F6)     ; ROB 编号: ROB3
    I3: Store F7, 0(F6)     ; ROB 编号: ROB4
    I4: Load  F8, 0(F6)     ; ROB 编号: ROB5
    ```

    数据依赖关系：

    - WAW: `I0 -> I1` (`0(F5)`)
    - WAR: `I2 -> I3` (`0(F6)`)
    - RAW: `I3 -> I4` (`0(F6)`)
    
    1. **WAW: `I0 -> I1` (`F5`) 如何解决？**
        - `I0` 和 `I1` 都是 Store 指令，且都要写入同一个内存地址 `0(F5)`。在 ROB 中，`I0` 的表项排在 `I1` 之前，因此即使 `I1` 先执行完成，它也**不能提交到内存**，必须等到 `I0` 提交后才能提交。因此不存在 WAW 危险。
    2. **WAR: `I2 -> I3` (`F6`) 如何解决？**
        - `I3` 是 Store 指令，它在 **Commit 阶段才会写入内存**，都等到 `I3` 能够提交的时候了，`I2` 肯定早就提交完数据（**写入寄存器**）并且离开 ROB 了，根本不可能有 WAR 危险。
    3. **RAW: `I3 -> I4` (`F6`) 如何解决？**
        - 这一种**稍微复杂一些**。硬件允许 `Load` 提前乱序读内存（不必傻等 `Store` 提交），但**前提是不能破坏 RAW 依赖**。为此 `Load` 指令在 EXE 第二步（**向 Memory Unit 发送内存读请求**）之前，硬件必须严格执行两条规则：
            - 检查 **ROB 中所有排在 `Load` 之前的 Store 指令**，确保**所有 Store 指令的有效地址都已经算出来了**，但凡有一条 Store 地址还没算出来，Load 就必须等待；
            - 检查 **ROB 中所有排在 `Load` 之前的 Store 指令** 的有效地址，确保**没有任何 Store 指令的有效地址与 Load 的有效地址冲突**：
                - **若有冲突**，则 Load 必须等待该 Store 提交后才能读内存。
                - **若无冲突**，`Load` 指令**可以越过这些 Store 指令，直接向 Memory Unit 发起读请求**。

#### 5.5.3 Summary on Tomasulo + ROB

将以上所有内容凝练成下面五句结论：

1. **`WAW, WAR -> register renaming / ROB`**：利用保留站及 ROB 提供的**动态重命名机制**，彻底消除了所有由寄存器名复用造成的假依赖。
2. **`RAW -> operand tracking / ROB`**：真数据依赖无法被消除，只能被严格遵守。Tomasulo 通过 RS 内的标签追踪（`Qj/Qk`，**约束寄存器操作**）与 ROB In-order Commit（**约束内存操作**），用硬件动态调度取代了静态流水线停顿。
3. **`RS <=> virtual registers (> registers)`**：**极具洞察力的一句等效**：从 ISA 层面看，体系结构寄存器数量极其有限；但在微架构底层，大量分布式的 **RS（以及 ROB）实质上构成了一个远大于架构寄存器数量的“虚拟/物理寄存器池”**。正是这个隐形池子，让处理器能够同时在流水线中维护**同一个架构寄存器在不同时间上的多个版本**。
4. **`CDB <=> bypass network`**：在简单流水线种，我们用 **Forwarding / Bypass** 这些静态硬连线处理数据冒险；而在多周期、多路径乱序处理器中，**执行延迟和目标都不确定**，**CDB 本质上就是一个由 Tag 寻址的动态、广播式全局旁路网络**。
5. **`In-order Issue -> OOO Execution -> In-order Commit`**：顺序发射保证控制流与依赖关系建立的正确性，乱序执行榨干功能单元利用率，顺序提交确保消灭冒险实现精确异常。

#### 5.5.4 Advantages & Disadvantages

##### 硬件动态调度的三大核心优势

1. **二进制可移植性**：静态调度一旦**换了一代微架构**（比如功能单元延迟改了、发射宽度变了），旧代码的调度顺序就不再最优，往往需要重新编译或维护多套二进制；动态调度由硬件在运行时实时适配，天然兼容所有历史二进制程序。
2. **解决编译期未知依赖**：
    * **指针别名问题**：编译期算不出两个指针是否指向同一地址，只能保守放弃重排；硬件在运行时拿到精确有效地址即可安全放行。
    * **数据依赖分支**：硬件配合动态分支预测和 ROB 投机执行轻松跨越分支边界。
    * **动态链接**：现代程序大量调用动态链接库（`.so` / `.dll`），编译期根本看不到跨库边界的代码全貌，**静态调度无从下手，动态调度却能无缝跨函数调用窗口调度**。
3. **容忍不可预测的延迟**：典型代表就是 **Cache Miss**（同一条 `L.D` 指令，命中时只要 3 周期，缺失时要 200 周期）。编译器在编译期**根本不可能猜出哪次访存会 Miss**，只有硬件动态调度能现场随机应变。

##### 硬件动态调度的两大代价

1. **Substantial increase in hardware complexity**：需要大量硅片面积、高功耗的 CAM/ROB/唤醒选择逻辑，且功能验证复杂度呈指数级上升。
  
    > *注：这也是为什么在功耗极度受限的早期嵌入式核、或以吞吐为王的 GPU/DSP 中，往往刻意舍弃复杂乱序调度，转而回归简单顺序流水线或编译器静态调度的原因。*

2. **Complicates exceptions**：不加 ROB 时会引发 Inprecise Exception。即便加了 ROB，为了支持在任意投机深度下发生异常或分支误预测时的精准现场还原与回滚，**硬件控制状态机依然非常庞杂**。

## VI. Multiple Issue

### 6.1 Introduction

之前的 Software Scheduling 和 Hardware Dynamic Scheduling 在介绍时，都是假设**每周期只发射一条指令**。然而，现代处理器为了进一步提升吞吐量，实现 $\text{CPI} < 1$，往往在每个时钟周期内**同时发射多条指令**，这就是所谓的 **Multiple Issue**。

实现方式：

- VLIW Processor: Very Long Instruction Word，**超长指令字**。每个指令字包含多个指令槽位，每个槽位对应一个功能单元。**编译器在编译期就将指令打包成一个指令字，硬件只需顺序发射即可**。对应**静态多发射**。
- Superscalar Processor: 超标量处理器。每个时钟周期内，硬件**动态调度**多条指令发射到多个功能单元。**编译器不需要知道底层微架构的功能单元数量和延迟**，只需按顺序生成普通指令流即可。对应**动态多发射**。

### 6.2 Static Multiple Issue: VLIW

**VLIW**: 将原本需要多条独立指令完成的操作，**打包**成一条非常宽的指令。特点是 **Static Scheduling**：与Tomasulo的“硬件在运行时动态找并行”不同，VLIW**完全依赖编译器**在编译期静态地把能并行执行的指令找出来，塞进同一个 Slot 里。硬件不负责找并行，只负责按顺序执行。

**示例**：考虑一个有 5 个功能 Slots 的 VLIW 处理器：

- 1 个**整数/分支**
- 2 个**独立的浮点**
- 2 个**独立的内存访问**。
- 每个 Slot 分配 16~24 位，总线宽达到 **80~120 位**。

因为一条指令有5个槽，如果编译器找不到足够的并行指令填满，就只能填 `NOP`。这会导致严重的**指令编码位浪费**。

**如何榨取并行度？** 

*   利用**Loop Unrolling**，打破循环迭代间的控制依赖，把不同迭代的指令塞进同一个槽里。
*   跨 Basic Block 的全局调度（利用分支预测等）。

#### Example

考虑如下指令流序列，循环展开 7 次后由编译器分配进入 VLIW。

```asm {data-red-lines="2 4 5 8"}
Loop: L.D F0,0(R1)
      stall
      ADD.D F4,F0,F2
      stall
      stall
      S.D F4,0(R1)
      DADDUI R1,R1,#-8
      stall
      BNE R1,R2,Loop
```

9 个 VLIW 指令字编码：

| Cycle | Memory reference 1 | Memory reference 2 | FP operation 1 | FP operation 2 | Integer operation/branch |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | `L.D F0,0(R1)` | `L.D F6,-8(R1)` | | | |
| **2** | `L.D F10,-16(R1)` | `L.D F14,-24(R1)` | | | |
| **3** | `L.D F18,-32(R1)` | `L.D F22,-40(R1)` | `ADD.D F4,F0,F2` | `ADD.D F8,F6,F2` | |
| **4** | `L.D F26,-48(R1)` | | `ADD.D F12,F10,F2` | `ADD.D F16,F14,F2` | |
| **5** | | | `ADD.D F20,F18,F2` | `ADD.D F24,F22,F2` | |
| **6** | `S.D F4,0(R1)` | `S.D F8,-8(R1)` | `ADD.D F28,F26,F2` | | |
| **7** | `S.D F12,-16(R1)` | `S.D F16,-24(R1)` | | | `DADDUI R1,R1,#-56` |
| **8** | `S.D F20,24(R1)` | `S.D F24,16(R1)` | | | |
| **9** | `S.D F28,8(R1)` | | | | `BNE R1,R2,Loop` |

* **吞吐率**：7 个元素 / 9 周期 $\approx$ **1.29 cycles/element**（零空白 Stall 周期）。
* **寄存器压力（`15 vs. 6`）**：7 次展开静态使用了 15 个浮点寄存器（`F0, F2, F4, ..., F28`），远高于基础循环版本。

#### VLIW Shortcomings

VLIW 的设计哲学是 **“极简硬件 + 极强编译器”** ——把所有依赖分析、重命名和调度全甩给编译器，从而省去 Tomasulo 庞大的 RS/CAM/CDB 硬件。但在通用计算领域，这种架构存在三个结构性硬伤：

##### 1. Code Size & Unused FUs

以上面的表格为例：

这张表一共占用了 $9\text{ 周期} \times 5\text{ 槽位} = \mathbf{45\text{ 个操作槽位}}$，但实际填入的有效指令只有 $7\text{ (L.D)} + 7\text{ (S.D)} + 7\text{ (ADD.D)} + 2\text{ (Int/Br)} = \mathbf{23\text{ 条}}$！

也就是说，**即便是在高度规则、且已经激进展开了 7 倍科学计算算法的浮点循环中，VLIW 槽位的有效利用率也只有 $23 / 45 \approx 51.1\%$**，将近一半的槽位是空转的 `NOP`。

若换成充满短基本块和条件分支的通用整数代码（如操作系统、编译、数据库），编译器能填满的槽位比例往往跌破 20%–30%。

##### 2. Lockstep Execution, No Hazard Detection

早期的 VLIW 处理器中，各个功能单元之间**没有动态调度缓冲，也没有硬件冒险检测与停顿隔离机制**，整个机器所有流水线像齿轮一样 **严格锁步（Lockstep）** 同步推进。

**后果就是局部停顿拖垮全局**：只要任意一个槽位在运行期触发了延迟（例如 **L1 D-Cache Miss**），**整颗 VLIW 处理器的全部 5 条通道必须全部冻结等待**！哪怕同一条或后续指令里的浮点加法器完全空闲且操作数就绪，也绝不允许超前执行。

因此，VLIW **对动态延迟极度敏感**。一旦遭遇 Cache Miss、TLB Miss、内存 Bank Conflict 或除零等运行时不可预测延迟，**VLIW 毫无掩盖延迟的能力**——与能够越过 Cache Miss 继续往下执行的 Tomasulo 乱序核心形成鲜明对比。

##### 3. Binary Code Compatibility

观察上面表格的调度结果可知，**每一条指令在哪个槽位、间隔几个周期**等全都**死死绑定了特定代际芯片的底层微架构参数**，

* 功能单元的数量与组合（`#FU`：例如必须是 2 Mem + 2 FP + 1 Int）；
* 每一级流水线的精确延迟（`latency`：例如 `L.D` 延迟必须是 2，`ADD.D` 延迟必须是 3）。

假设下一代芯片工艺升级，晶体管变多了，架构师想把浮点加法器从 2 个扩成 4 个，或者因为拉高主频把 `L.D` 的访存延迟从 2 周期改成 3 周期，由于纯 VLIW **没有硬件冒险检测电路**，直接运行上一代编译出来的二进制代码，不仅无法利用新增的 2 个加法器，还会因为延迟不匹配**直接算出错误结果**！

这意味着**硬件每迭代一次，所有软件都必须全部重新编译**。在强调软件生态向后兼容的通用桌面/服务器市场（如 x86 / ARM），这是致命的商业硬伤。

### 6.3 Dynamic Multiple Issue: Superscalar

**Dynamic Multiple Issue (Superscalar)**：本质上就是 **多发射前端 + Tomasulo Dynamic Scheduling + ROB Speculative Execution** 三者的结合体。

#### 6.3.1 Superscalar Microarchitecture

![alt text](assets/image-23.webp)

相比我们在 [Part 1](../instruction-level-parallelism-1/index.md) 中介绍的 “单发射 Tomasulo + ROB” 微架构，引入 Multiple Issue 后，主要如下几个方面的变化：

1. **前端 Instruction Queue 多路出队**：不再是每个周期从队列头部只取 1 条指令，而是每个周期同时取出并并行译码/发射 **$N$ 条指令**。
2. **加宽操作数总线（`Widen the bus` $\rightarrow$ `Operand buses` & `Operation bus`）**：每周期同时发射 $N$ 条指令，意味着同一周期最多需要从寄存器堆和 ROB 同时读出 **$2N$ 个源操作数**，**Operand Bus** 与**寄存器堆/ROB 读端口**必须按 $N$ 倍加宽。
3. **加宽结果广播总线（`Widen the bus` $\rightarrow$ `Common data bus (CDB)`）**：**必须配备多条并行的 CDB**（如 $N$ 条 CDB，对应每周期最多 $N$ 个结果同时广播写回 ROB 并唤醒 RS），同时 ROB 顶部的**提交端口**（`Reg # / Data`）也必须随之加宽。

#### 6.3.2 Difficulty of Multiple Issue

动态超标量无论是否带 ROB 投机，**整颗处理器最难设计、最容易卡住主频的瓶颈阶段都在 `Issue`（含寄存器重命名）阶段**。

当硬件试图在一个时钟周期内，把连续的 $N$ 条指令 $(I_0, I_1, \dots, I_{N-1})$ 同时推进后端时，必须在**单周期内**原子性地协同完成三件事：

##### Dependency（组内 + 组间依赖检测）

如果只有 1 条指令发射，只需去查 `Qi` 寄存器状态表即可。

但现在 $I_0$ 和 $I_1$ 在**同一个周期**发射，$I_0$ 还没有来得及把结果标签写进 `Qi` 触发器！
因此，

- 如果遇到组内 **RAW 依赖**（例如同周期发射 `I0: ADD.D F0, F2, F4` 和 `I1: SUB.D F6, F0, F8`），$I_1$ 去查 `Qi[F0]` 会读到过时的旧值！硬件必须**用纯组合逻辑直接对比组内所有指令的源寄存器与更早指令的目的寄存器**，发现冲突后直接将 $I_1$ 的 `Qj` 重定向到 $I_0$ 刚刚分配的 ROB 编号上。
- 如果组内发生 **WAW 写冲突**（`I0` 和 `I1` 都写 `F0`），硬件必须通过优先级仲裁，确保该周期结束时 `Qi[F0]` 最终锁存的是**更年轻的 `I1`** 的 ROB 编号，而不是被 `I0` 覆盖。

注意这里体现出的**动态 Superscalar 相比静态 VLIW 的巨大优势**：

* 在**静态 VLIW** 中，如果同周期的 $I_0$ 和 $I_1$ 之间存在 RAW 数据依赖，$I_1$ **必须截断停顿**，下一周期（甚至等运算完）才能发；
* 而在**带 RS 的 Superscalar** 中，**组内存在数据依赖完全不需要截断 Bundle！** $I_0$ 和 $I_1$ 照样在同一个周期一起发射，硬件只需要通过上述组内比较器发现依赖，直接把 $I_0$ 对应的 ROB 编号直接编码写入 $I_1$ 保留站的 `Qj/Qk` 字段即可，后续 $I_1$ **在保留站里自动等待唤醒**。


##### Assign ROB（连续分配 ROB 槽位）

同时检查 ROB 尾部**是否有至少 $N$ 个空闲表项**，并依次为 $I_0 \dots I_{N-1}$ 分配 `tail, tail+1, ..., tail+N-1`。

##### Update RS（多路分配保留站与更新映射）

需要计算组内前缀和——例如如果 $I_0$ 和 $I_1$ 都是 FP 加法指令，硬件不能把它们俩分配到同一个空闲槽位 `Add1` 上，必须**能并行将** $I_0$ 塞进第一个空闲槽位 `Add1`，把 $I_1$ 塞进第二个空闲槽位 `Add2`。

---

#### 6.3.3 Approaches of Multiple Issue

##### M1: 半周期倍频发射

* **原理**：在 1 个主时钟周期内切出 2 个半周期（例如分别利用时钟上升沿和下降沿，或 $2\times$ 局部时钟）：前半周期先让 $I_0$ 走完单发射逻辑并更新 `Qi`/ROB/RS 触发器；后半周期再让 $I_1$ 照常读取更新后的 `Qi` 发射。
* **硬伤**：受限于芯片主频和触发器建立/保持时间（Setup/Hold Time），不可能把一个几 GHz 的时钟切分成 4 份或 8 份，因此这种方法**上限最多支持 2-issue**。

##### M2: 全并行组合逻辑检测：
   
* **原理**：在一个周期内，用专门的**交叉比较器矩阵和优先级多路选择器**，一口气把同组 $N$ 条指令之间的所有依赖、RS 分配和 `Qi` 更新**全部用组合逻辑算完**。

##### M3: 按指令类别限制发射束

* **做法**：规定每个周期发射的指令束（Bundle）中，**每一类功能单元最多只允许包含 1 条指令**。
    * 例如经典 4-issue 配置：`1 FP + 1 Integer + 1 Load + 1 Store`。
* **好处**：彻底消灭了**组内同类型功能单元的结构冒险竞争**！例如：
    * RS Slot 分配难度降低，因为无论是 FP 指令还是 INT 指令，一个 Bundle 都只有 1 条。
    * **大幅减少了组内 WAW 冲突**，因为整数指令与浮点指令**写回不同寄存器堆**，仅剩 **Load 指令写寄存器**时可能会存在冲突。

---

#### 6.3.4 Issue Complexity Analysis

Multiple Issue 的逻辑复杂度是 $O(~N^2)$，其中 $N$ 是发射宽度。如下是详细分析：

1. 假设每周期同时发射 $N$ 条指令，每条指令有 2 个源寄存器和 1 个目的寄存器；
2. 对于组内第 $j$ 条指令：
    - 它的 2 个源寄存器必须与它前面所有指令 $I_0, I_1, \dots, I_{j-1}$ 的目的寄存器进行**两两比对**（**RAW 检测**）；
    - 同时目的寄存器也要两两比对（**WAW 优先级仲裁**）。
3. 两两比对的比较器总数 $= 2 \times \sum_{j=0}^{N-1} (j+1) = N(N-1) = O(N^2)$！

此外，还有随 $N$ 增长的 $O(N^2)$ 级**多路选择网络**和**前缀和空闲槽位分配**电路。当 $N$ 从 2 增大到 8 时，比较器、互连线寄生电容和关键路径延迟会呈平方级恶化，这就是为什么几十年来商用 CPU 的发射宽度大多卡在 4~6 之间的用原因。

---

#### 6.3.5 Multiple Completion/Commit

只有前端 $N$-issue 还不行，**整个动态调度流水线必须首尾带宽匹配**：

* **Multiple Completion**：**即 $N$ 条 CDB**。这会导致每个保留站槽位内的**唤醒比较器**数量直接乘以 $M$ 倍，带来功耗和面积灾难。
* **Multiple Commit**：ROB 队头每周期不能只检查和退休 1 条指令，必须支持同时检查队头连续的 $N$ 个表项：是否均 `Ready == Yes`、是否含异常、是否含未解析/误预测分支？并在同一周期内**提供 $N$ 个写端口**同时更新 RF 和 Memory / D-Cache。

**Complicated in parallel!** 从前端 $O(N^2)$ 的重命名与依赖检测，到中端多 CDB 的唤醒仲裁，再到后端多端口 ROB 提交与多端口寄存器堆，动态超标量的每一倍宽度扩张，换来的都是**硬件复杂度的非线性暴涨**。

---

#### 6.3.6 Integrated Instruction Fetch Unit

在多发射处理器中，如果每个周期要取多条指令（例如 4-wide 或 8-wide），`IF` 已经不能是简单的单周期组合/时序逻辑阶段，而需要演进为一个**独立的整体化前端子系统（Monolithic Unit）**。需要集成如下功能：

* **Branch Prediction 以及 Instruction Prefetch**：Multiple Issue 下每个周期可能跨过多个预测点，取指单元必须**提前预测控制流并超前预取**，防止后端执行单元“饿死”。
* **指令访存与缓冲（Instruction Memory Access & Buffering）：**
    * **跨越 Cache 行**： 比如多发射、指令集支持变长指令、或者对齐问题，一次取指请求可能**跨越两个 Cache Line 甚至两个 Bank**。集成取指单元需要处理跨行拼接、对齐与多端口/交错访问。
    * **指令缓冲队列**：作为**取指前端**与**译码/发射后端**之间的解耦缓冲，平滑分支预测气泡、Cache Miss 延迟以及后端发射带宽波动。

---

### 6.4 Unified Physical Register File

在前面的 Tomasulo + ROB 章节中，我们可以看多存在在诸如如下一般复杂的数据搬运流：

- RS 从 RF 中取操作数
- RS 从 ROB 中取操作数
- RS 监听 CDB
- CDB 数据广播到 ROB
- ROB 又会把数据提交到 RF
- ...

搬运的次数太多了，而且每次搬运的数据量还不小（例如一个寄存器数据宽度就是 32bit 或者 64bit），**在引入 Multi Issue 后带宽需求膨胀更大，CDB 和比较/多路选择器网络非常复杂，来回搬运情况更复杂**。

![alt text](assets/image-24.webp)

上图右侧的方式采用了一种更灵活的做法——**Unified Physical Register File，统一物理寄存器堆**。它将寄存器类型分为：

- **ARF**: Architectural Register File，**体系结构寄存器堆**。它是 ISA 层面定义的寄存器集合，数量有限（例如 32 个整数寄存器、32 个浮点寄存器），用于**程序员和编译器可见的寄存器操作**，属于 Software/Hardware Interface。
- **PRF**: Physical Register File，**物理寄存器堆**。它是实际硬件中实现的寄存器集合，数量通常远比软件/Compiler 可见的 ARF 多，用于存储中间结果和暂存数据。

我们会动态维护一张**寄存器映射表（Register Mapping Table, RMT）**，它**将每个 ARF 寄存器映射到一个 PRF 寄存器**，并且**动态更新和决定**每一个 ARF 寄存器的**最新值**究竟存放在哪个 PRF 寄存器中。

例如如下示例：

1. Decode 阶段：通过映射表（Decode Stage Register Mapping）重命名。
2. Issue 阶段：直接从 PRF 读取操作数，送到功能单元（FU）。
3. Completion 阶段：FU 计算完，**结果直接写回 PRF（不经过 ROB）**。
4. Commit 阶段：**只需要修改映射表（更新 Committed Register Mapping，即提交指针）**，将**新的 PRF 映射为架构可见的状态**。原来的旧 PRF 对应的**映射被释放**，变成空闲物理寄存器（Free List）。

**优点**：数据只在 PRF 和 FU 之间双向流动，**消除了数据在 ROB 和 ARF 之间的搬运**，大大降低了硬件功耗，减少了布线延迟。

### 6.5 Speculation in Multiple Issue

1.  **推测失败会降低性能并增加功耗**
    *   **Flush**：在 Multiple Issue 中，如果一次取 4 条指令，推测失败就意味着要 Flush 掉流水线中的大量指令。深流水线加上宽发射，**冲刷的代价**是极其惨痛的。
    *   **Additional misses**：Speculative EXE 时，错误路径上的 Load 指令可能会把**没用的数据**拉入 L1 Cache，甚至污染 TLB，并且白白消耗了**动态功耗**。
    *   **Prevent speculative code from causing higher costing**：防止 Speculation **引发高代价**。例如 Speculative EXE 的 Load 指令在 L1 未命中，硬件通常**不会**让它立刻去访问 L2 或内存。因为 L2/内存的**访问延迟极长、功耗极大**。处理器会挂起这个推测访存，直到该分支被证实正确，才允许向下级存储层次发起请求。

2.  **推测执行需要更多硬件资源**
    *   **面积与功耗**：为了支持深度的乱序和推测，处理器需要巨大的 **ROB**、**PRF**、以及 **LSQ**。这会产生大容量的 SRAM 和多端口的寄存器堆，占据芯片的极大面积，增大静态漏电功耗。

> 补充：跨 Branches Speculate
>
> - Complicates speculation **recovery**
> - **No** processor can **resolve multiple branches** per cycle

因此，推测**只有在显著提升性能时才是高能效的**。

!!! Note "INT vs. FP about Speculation"
    *   **FP（浮点计算型）**：如矩阵乘法、科学计算。代码通常是**紧密的嵌套循环**，分支极少，且**极易预测**。**推测准确率极高**，收益巨大。
    *   **INT（整型控制型）**：如压缩、解析、图遍历。代码中包含大量 `if-else`、Pointer Chasing，分支极不规则。**推测错误率极高**。
    
    **设计启示**：在一些功耗受限的设备（如移动端 SoC 或边缘计算芯片）上，硬件甚至可以根据当前运行的应用程序类型，**动态关闭**高度激进的推测机制，从而省下巨额的无效翻转功耗。

## VII. Multi-threading

### 7.1 Motivation for Multi-threading

已经具备宽此前介绍的的 **Software Scheduling、Dynamic Scheduling、Multiple Issue** 等技术的 Superscalar CPU，仍可能存在大量 Idle Issue Slots。

- 单线程内部存在 Data / Control Dependence，**可利用的 ILP 有上限**。
- **Cache Miss、长延迟访存、分支预测失败**等事件可能使执行单元和 Issue Slots 长时间闲置。

如下是一个 8-way Superscalar 的执行槽位利用率统计：

![alt text](assets/image-25.webp)

> From: Tullsen, Eggers, and Levy, “Simultaneous Multithreading: Maximizing On-chip Parallelism, ISCA 1995

**Multi-Threading** 的思路是引入 **Thread-Level Parallelism (TLP)**：由多个相对独立的线程提供指令流，**当一个线程因依赖或长延迟操作无法充分使用硬件时，让其他线程利用这些资源**。典型场景包括科学计算或者多个并发应用。

与通常对程序员较透明的硬件 ILP 挖掘不同，**TLP 往往需要对程序员/Compiler 暴露可并行执行的线程**。

### 7.2 Hardware Support for Multi-threading

硬件多线程的核心是：**多个线程保留各自的执行上下文，同时共享同一处理器的部分执行资源**。

- **Independent Thread Context**：每个硬件线程需要**独立的 PC、ARF**状态等。若线程属于不同地址空间，还需要能够区分各自的地址转换上下文（例如页表根信息）。
- **Shared Resources**：多个线程可以共享 FU、流水线及部分 Memory Hierarchy。
- **Fast Thread Switching**：处理器可在硬件层面快速选择不同线程的指令执行，避免每次切换都由软件保存、恢复全部上下文。

### 7.3 Multi-threading Categories

根据不同线程的指令如何占用处理器发射槽位，主要分为以下三种方式。

#### ① Coarse-Grained Multithreading

**仅当当前线程遇到高代价 Stall（例如 L2 Cache Miss）时，才切换到其他线程。**

- **优点**：切换次数较少；当前线程正常执行时不会因轮换其他线程而降低其发射机会。
- **缺点**：切换时可能需要**冻结或排空原流水线**，再启动另一线程。因此**不适合频繁处理短 Stall**。
- **适用特点**：更擅长隐藏远大于流水线重新填充开销的**长延迟停顿**。

#### ② Fine-Grained Multithreading

**以每条指令或每个周期为粒度，在不同线程间交替选择指令流**；常见策略是 Round-Robin，并跳过暂时不可运行的线程。

- **优点**：其他线程可以持续填补当前线程的空闲周期，从而隐藏短、长两类 Stall。
- **缺点**：需要支持**周期级快速切换**；即使某个线程**本身没有 Stall**，它也可能必须等待其他线程，因此单线程执行进度可能变慢。
- **案例**：Sun Niagara。

#### ③ Simultaneous Multithreading（SMT，同时多线程）

**同一个周期内，允许来自不同线程的指令共同占用多个 Issue Slots。** 它将多线程的 **TLP** 与宽发射处理器内部的 **ILP** 相结合。

例如，在 4-wide Superscalar 中，若 Thread A 当前只有两条可发射指令，SMT 可以让 Thread B 的可发射指令使用剩余槽位，而不必空置。

![alt text](assets/image-26.webp)

| 类型 | 何时切换 / 选择线程 | 同周期能否混合发射多个线程 | 主要权衡 |
|---|---|---|---|
| **Coarse-Grained MT** | 遇到长延迟 Stall 时切换 | 通常不能 | 切换少，但存在 Pipeline Refill 开销 |
| **Fine-Grained MT** | 几乎每周期轮换 | 通常不能 | 更易隐藏 Stall，但会分摊单线程发射机会 |
| **SMT** | 每周期动态选择多个线程的就绪指令 | **可以** | 提高发射槽位利用率，但资源竞争和控制逻辑更复杂 |

### 7.4 Simultaneous Multithreading (SMT)

#### ① Hardware Implementation

SMT 可以充分利用此前介绍的 **Dynamic Scheduling + Register Renaming + Out-of-Order Execution** 硬件基础：

1. **Per-Thread PC / Rename State**：不同线程**具有独立 PC、寄存器映射关系和架构状态**；即使都使用相同的 ISA 寄存器编号，也不会错误地产生跨线程的寄存器依赖。这一点**由每个 Thread 的独立 Rename Table, RMT (Register Mapping Table) 来保证**。
2. **Shared OoO Datapath**：来自不同线程的指令进入**共享的调度与执行资源**，利用 RS、FU 和结果传输网络完成动态调度，从而填满原本闲置的 Issue Slots。
3. **Independent Commit**：需要保证**每个线程内部**的指令按程序顺序提交。这一点可以通过为不同线程逻辑上维护**独立的 ROB** 来实现。

因此，相比复制多个完整 CPU Core，SMT 的主要目标是以额外的线程状态和调度逻辑，更充分地利用已有执行资源。

#### ② SMT Challenges

SMT 并非没有代价，课件 P140 主要指出：

- **Lager Register File**：需要容纳多个线程的独立寄存器上下文和更多 In-flight 指令状态。
- **Issue / Commit Complexity**：需要在**更多候选指令**之间分配发射资源，并协调**不同线程的完成与提交**。这些逻辑可能影响关键路径和 Clock Cycle Time。
- **Cache / TLB Contention**：不同线程竞争共享 Cache、TLB 等资源，可能**增加 Miss 或冲突**，甚至导致个别线程性能下降。

**Summary**：ILP 主要挖掘**单个线程内部**的独立指令，而硬件多线程利用**不同线程之间**的独立性。特别是 SMT，将 ILP 与 TLP 结合，主要改善单核的**执行资源利用率和整体吞吐率**，但并不保证每个线程的执行延迟都降低。


## Appendix

<div class="card-grid">

<a class="note-card blue" href="./process-vs-thread/">
  <span class="card-icon" aria-hidden="true">🗂️</span>
  <div class="card-title">Process vs Thread</div>
  <p class="card-desc">进程、线程与同时多线程</p>
</a>
</div>