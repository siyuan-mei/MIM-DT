// Research Proposal content. Every text cell is a bilingual pair; {f:key:d} placeholders are filled from facts.json
// (actual project outputs). Thresholds written as "≥ …" / "< …" in acceptance columns are PROPOSED criteria.
export type L2 = { en: string; zh: string };
const L = (en: string, zh: string = en): L2 => ({ en, zh });  // zh defaults to en for language-neutral cells (units, metric names)
export type Block = { p: L2 } | { h: L2 } | { list: L2[] } | { eq: string; note?: L2 } | { table: { head: L2[]; rows: L2[][] } } | { svg: 'arch' | 'gantt' } | { compare: Compare };
export interface Compare { title: L2; a: L2; b: L2; rows: [L2, L2, L2][]; choice: L2; experiment: L2 }
export interface Sec { id: string; num: string; title: L2; blocks: Block[] }

const ROWS_C = (o: [string, string, string, string, string, string][]) => o.map(([ae, az, be, bz, ce, cz]) => [L(ae, az), L(be, bz), L(ce, cz)] as [L2, L2, L2]);

export const PROPOSAL: Sec[] = [
  { id: 'r0', num: '0', title: L('Summary and starting point', '摘要与起点'), blocks: [
    { p: L('Goal: an individualized, multimodal muscle digital twin of the lower limb that reconstructs a subject’s anatomy from MRI, drives it with that subject’s measured motion and muscle activation, predicts three-dimensional muscle deformation, and is validated against independent measurements of the same subject.',
      '目标：构建下肢个体化多模态肌肉数字孪生——从 MRI 重建受试者解剖，用该受试者实测的运动与肌肉激活驱动，预测三维肌肉形变，并以同一受试者的独立测量进行验证。') },
    { table: { head: [L('Layer', '层面'), L('Current PoC (V1, implemented)', '当前 PoC（V1，已实现）'), L('Proposed validated system', '拟建立的验证系统')], rows: [
      [L('Anatomy', '解剖'), L('one MRI case; pretrained segmentation, mean Dice {f:dice_mean:3} on {f:n_scored:0} structures; reference tendons', '单例 MRI；预训练分割，{f:n_scored:0} 个结构平均 Dice {f:dice_mean:3}；肌腱取自参考'), L('N subjects; corrected muscle + tendon + aponeurosis labels; topology checks', 'N 名受试者；修正的肌肉、肌腱与腱膜标注；拓扑检查')],
      [L('Functional model', '功能模型'), L('similarity ICP + TPS onto MRI bones; MRI hip centre; HJC error of generic model {f:hjc:1} mm', '相似变换 ICP + 薄板样条映射到 MRI 骨骼；MRI 髋关节中心；通用模型髋中心误差 {f:hjc:1} mm'), L('subject knee kinematics from multi-pose MRI; ultrasound-confirmed insertions', '基于多体位 MRI 的受试者膝关节运动学；超声确认止点')],
      [L('Motion and EMG', '运动与肌电'), L('cross-subject: OpenCap squat (IK reproduced ≤ {f:ik_max:2}°), UCI sEMG → activation', '跨受试者：OpenCap 深蹲（逆运动学复现 ≤ {f:ik_max:2}°），UCI 表面肌电 → 激活'), L('same-session video + mocap + sEMG (with MVC) on one trigger', '同次采集的视频 + 动作捕捉 + 表面肌电（含 MVC），共享触发')],
      [L('Deformation', '形变'), L('geometric model (exact volume) + single-muscle FEM, a ≤ 0.75 converged', '几何模型（精确体积）+ 单肌肉有限元，a ≤ 0.75 收敛'), L('multi-muscle FEM with sliding contact; calibrated materials; real-time surrogate', '含滑移接触的多肌肉有限元；标定材料；实时代理模型')],
      [L('Validation', '验证'), L('segmentation vs expert labels; landmarks; numerical verification', '分割与专家标注对比；标志点；数值验证'), L('ultrasound + dynamometry (+ multi-pose MRI) of the same subject; leave-subject-out', '同一受试者的超声 + 测力（+ 多体位 MRI）；留一受试者')]] } }] },

  { id: 'r1', num: '1', title: L('Overall architecture and core algorithms', '总体架构与核心算法'), blocks: [
    { svg: 'arch' },
    { p: L('Observed inputs (blue) are never modified; every intermediate variable is a versioned file with explicit units and frame; physical constraints (orange) act inside the modules; validation references (green) are kept out of all fitting.',
      '观测输入（蓝）从不修改；每个中间变量都是带有明确单位与坐标系的版本化文件；物理约束（橙）作用于模块内部；验证参考（绿）不参与任何拟合。') },
    { table: { head: [L('Interface', '接口'), L('Representation', '数据表示'), L('Frame / units', '坐标系 / 单位'), L('Producer → consumer', '生产者 → 使用者')], rows: [
      [L('MRI volume', 'MRI 体数据'), L('NIfTI, int16, affine', 'NIfTI，int16，仿射矩阵'), L('RAS mm (from DICOM LPS)', 'RAS mm（由 DICOM LPS 转换）'), L('ingestion → segmentation', '导入 → 分割')],
      [L('Label maps', '标签图'), L('NIfTI uint16 / layered uint8', 'NIfTI uint16 / 分层 uint8'), L('same voxel grid as MRI', '与 MRI 相同体素网格'), L('segmentation → meshing, benchmark', '分割 → 网格化、评估')],
      [L('Surfaces', '表面网格'), L('VTP triangles, watertight', 'VTP 三角网格，水密'), L('LPS mm', 'LPS mm'), L('meshing → registration, FEM, web', '网格化 → 配准、有限元、网页')],
      [L('Body frames', '体坐标系'), L('4×4 similarity, TPS controls', '4×4 相似变换、薄板样条控制点'), L('body m → LPS mm', '体坐标 m → LPS mm'), L('registration → OpenSim', '配准 → OpenSim')],
      [L('Joint state q(t)', '关节状态 q(t)'), L('.mot / JSON time series', '.mot / JSON 时间序列'), L('rad (deg on display), s', 'rad（显示为度），s'), L('IK → FK, deformation', '逆运动学 → 正运动学、形变')],
      [L('Bone transforms T(t)', '骨骼变换 T(t)'), L('3×4 per body per frame', '每体段每帧 3×4'), L('ground: x ant., y sup., z right; m', '地面：x 前、y 上、z 右；m'), L('OpenSim → deformation, web', 'OpenSim → 形变、网页')],
      [L('Excitation e(t), activation a(t)', '兴奋 e(t)、激活 a(t)'), L('float arrays', '浮点数组'), L('dimensionless [0,1]; 1 kHz → 50 Hz', '无量纲 [0,1]；1 kHz → 50 Hz'), L('EMG → FEM, force model', '肌电 → 有限元、力模型')],
      [L('Tet mesh, fibres', '四面体网格、纤维'), L('nodes, elements, unit vectors', '节点、单元、单位向量'), L('ground m (femur fixed)', '地面 m（股骨固定）'), L('Gmsh → ArtiSynth', 'Gmsh → ArtiSynth')],
      [L('Deformed states V(t)', '形变状态 V(t)'), L('float32 / int16 buffers, shared topology', 'float32 / int16 缓冲，共享拓扑'), L('femur frame m', '股骨坐标系 m'), L('FEM / geometric → evaluation, web', '有限元 / 几何 → 评估、网页')]] } }] },

  { id: 'r2', num: '2', title: L('Multimodal processing, registration and fusion', '多模态处理、配准与融合'), blocks: [
    { table: { head: [L('Step', '步骤'), L('Method', '方法'), L('Output', '输出'), L('Status', '状态')], rows: [
      [L('MRI preprocessing', 'MRI 预处理'), L('dcm2niix; voxel-exact check against vendor/stitched volumes; lossless reorientation; bias-field correction only for intensity-based steps', 'dcm2niix；与厂商/拼接体数据逐体素核对；无损重定向；仅在基于强度的步骤中做偏置场校正'), L('verified NIfTI + provenance report', '经核对的 NIfTI + 来源报告'), L('implemented (no bias correction needed)', '已实现（无需偏置校正）')],
      [L('Video motion', '视频运动'), L('calibrated multi-view cameras → 2-D keypoints → triangulation → marker augmentation → OpenSim IK with joint limits', '标定多视角相机 → 二维关键点 → 三角化 → 标记点增强 → 含关节限位的 OpenSim 逆运动学'), L('q(t), marker residuals', 'q(t)、标记点残差'), L('IK reproduced; video stage needs calibration', '逆运动学已复现；视频阶段需标定')],
      [L('EMG', '肌电'), L('band-pass 20–450 Hz, data-driven mains notch, rectification, 6 Hz envelope, MVC normalization, activation dynamics', '20–450 Hz 带通、数据驱动的工频陷波、整流、6 Hz 包络、MVC 归一化、激活动力学'), L('e(t), a(t) per muscle', '各肌肉的 e(t)、a(t)'), L('implemented (relative normalization)', '已实现（相对归一化）')],
      [L('Spatial registration', '空间配准'), L('bone-wise similarity ICP → TPS; mocap markers ↔ MRI skin/bony landmarks for the same subject', '逐骨相似变换 ICP → 薄板样条；同一受试者的动作捕捉标记点 ↔ MRI 皮肤/骨性标志点'), L('T_body→MRI, marker offsets', 'T_body→MRI、标记点偏移'), L('bones implemented; markers need same subject', '骨骼已实现；标记点需同一受试者')],
      [L('Temporal synchronization', '时间同步'), L('hardware TTL trigger to cameras, EMG and dynamometer; residual offset by cross-correlating a shared impulse event; EMD estimated separately from force onset', '向相机、肌电与测力计发送硬件 TTL 触发；以共享冲击事件的互相关估计残余偏移；机电延迟由力起始单独估计'), L('common timeline, offset < 2 ms', '统一时间轴，偏移 < 2 ms'), L('planned (no shared trigger in public data)', '计划中（公开数据无共享触发）')],
      [L('Functional correspondence', '功能对应'), L('TPS-warped attachments refined by ultrasound / MRI insertion areas; moment-arm check against imaging', '以超声 / MRI 止点区域修正薄板样条映射的附着点；与影像对比检查力臂'), L('subject OpenSim model', '受试者 OpenSim 模型'), L('partially implemented', '部分实现')],
      [L('Neuromuscular integration', '神经肌肉整合'), L('EMG-informed Hill-type model calibrated to dynamometer moments (CEINMS-style); activation drives FEM active stress (no double counting with OpenSim actuators)', '以测力计力矩标定的肌电驱动 Hill 型模型（类似 CEINMS）；激活驱动有限元主动应力（不与 OpenSim 驱动器重复计算）'), L('muscle forces, a(t) for FEM', '肌肉力、供有限元使用的 a(t)'), L('planned', '计划中')]] } },
    { h: L('Handling missing observations', '缺失观测的处理') },
    { table: { head: [L('Missing', '缺失'), L('Fallback (labelled in all outputs)', '替代方案（在所有输出中标注）')], rows: [
      [L('raw video / calibration', '原始视频 / 标定'), L('published processed kinematics; IK reproduction as check', '公开的处理后运动学；以逆运动学复现作检查')],
      [L('same-subject motion or EMG', '同一受试者的运动或肌电'), L('joint-coordinate transfer from another subject (cross-subject transfer)', '从其他受试者迁移关节坐标（跨受试者迁移）')],
      [L('MVC', 'MVC'), L('relative normalization; no force claims', '相对归一化；不作力的结论')],
      [L('EMG channel of a muscle', '某肌肉的肌电通道'), L('synergist proxy (e.g. VM for VL), explicitly marked', '协同肌代理（如以 VM 代替 VL），明确标注')],
      [L('tendon labels', '肌腱标注'), L('reference annotation in hybrid anatomy, never reported as automatic', '混合解剖中使用参考标注，绝不作为自动结果报告')]] } }] },

  { id: 'r3', num: '3', title: L('Anatomical reconstruction and dynamic deformation', '解剖重建与动态形变'), blocks: [
    { h: L('Segmentation and surfaces', '分割与表面') },
    { p: L('Pretrained whole-body muscle segmentation (no training in the PoC) followed by expert correction where needed; surfaces by label-preserving isosurfacing with non-shrinking smoothing.', '预训练全身肌肉分割（PoC 阶段不训练），必要时由专家修正；表面采用保持标签的等值面提取与不收缩的平滑。') },
    { eq: 'Dice = 2|P∩R| / (|P|+|R|),   HD95 = max(P95 d(∂P→∂R), P95 d(∂R→∂P))  [mm]' },
    { h: L('Functional anatomy', '功能解剖') },
    { eq: 'min_{s,R,t} Σ_i ‖ s R g_i + t − m_{π(i)} ‖²   (trimmed, symmetric ICP)        f(x) = A x + b + Σ_k w_k ‖x − c_k‖   (3-D TPS)' },
    { p: L('Bones are never deformed during motion: TPS only moves attachment points and wrap centres; the hip centre comes from a sphere fit to the femoral head (image-derived).', '运动过程中骨骼从不形变：薄板样条只移动附着点与包裹面中心；髋关节中心来自股骨头的球面拟合（基于影像）。') },
    { h: L('Geometric deformation (implemented)', '几何形变（已实现）') },
    { eq: 'v′ = (1−w(u)) v + w(u) A(t) v,   v″ = v′ + α g(u) r⊥(v′),   α s.t. Vol(v″) = Vol₀,   g(u) = 4u(1−u)', note: L('u: Laplace field between attachments; A(t): line-of-action-driven distal motion.', 'u：附着之间的拉普拉斯场；A(t)：由作用线驱动的远端运动。') },
    { h: L('Physics-based deformation (implemented for one muscle; proposed multi-muscle)', '基于物理的形变（单肌肉已实现；拟扩展到多肌肉）') },
    { eq: 'Ψ = c₁₀(Ī₁−3) + κ/2 (J−1)² + Ψ_fibre(λ_f) + a · σ_max f_L(λ_f) λ_f-dependent active term;   f = F f₀ / ‖F f₀‖' },
    { p: L('Equilibrium ∇·P = 0 with: fixed femoral attachment (Dirichlet), distal aponeurosis coupled by tendon springs to the kinematically prescribed insertion, frictionless sliding contact between muscles and with bone (proposed), quasi-static implicit stepping.', '平衡方程 ∇·P = 0：股骨附着固定（Dirichlet），远端腱膜经肌腱弹簧耦合到运动学给定的止点，肌肉之间及与骨之间的无摩擦滑移接触（拟建），准静态隐式推进。') },
    { h: L('Computational acceleration (proposed)', '计算加速（拟建）') },
    { p: L('Offline FEM states on HPC (embarrassingly parallel) → reduced-order basis (PCA of nodal displacements) → optional learned surrogate f(pose, activation, shape code) → browser playback; accuracy always checked on held-out FEM states and independent measurements.', '在 HPC 上离线计算有限元状态（高度并行）→ 降阶基（节点位移 PCA）→ 可选的学习代理 f(姿态, 激活, 形状编码) → 浏览器回放；精度始终在留出的有限元状态与独立测量上检验。') }] },

  { id: 'r4', num: '4', title: L('Model selection and technical alternatives', '模型选择与技术方案比较'), blocks: [
    { compare: { title: L('Segmentation: general-purpose vs specialized musculoskeletal model', '分割：通用模型 vs 专用肌骨模型'), a: L('General anatomy segmenter', '通用解剖分割器'), b: L('Muscle-specific pretrained model (chosen)', '肌肉专用预训练模型（采用）'),
      rows: ROWS_C([['Output', '输出', 'organ / muscle groups', '器官 / 肌群', 'individual thigh and leg muscles + bones', '大腿与小腿单块肌肉 + 骨骼'], ['Data needed', '所需数据', 'none (pretrained)', '无（预训练）', 'none (pretrained)', '无（预训练）'],
        ['Limitation', '局限', 'quadriceps heads merged', '股四头肌各头合并', 'no tendons; merged small muscles', '无肌腱；小肌肉合并'], ['Cost', '成本', '< 1 GPU-min per volume', '每例 < 1 GPU 分钟', '≈ 1 GPU-min per volume (measured 46 s)', '每例约 1 GPU 分钟（实测 46 s）']]),
      choice: L('Individual muscles are required for the VL model.', 'VL 模型需要单块肌肉。'), experiment: L('Per-structure Dice/HD95 of both on the same MRI against expert labels.', '在同一 MRI 上与专家标注对比两者的逐结构 Dice/HD95。') } },
    { compare: { title: L('Personalization: rigid / affine vs non-rigid', '个体化：刚性 / 仿射 vs 非刚性'), a: L('Per-segment scaling (similarity / affine)', '分段缩放（相似 / 仿射）'), b: L('Similarity + TPS (chosen)', '相似变换 + 薄板样条（采用）'),
      rows: ROWS_C([['Mechanism', '机制', 'one transform per bone', '每块骨一个变换', 'smooth warp from surface correspondences', '由表面对应得到的平滑形变'], ['Residual', '残差', '1.6–3.1 mm surface (measured, similarity only)', '表面 1.6–3.1 mm（实测，仅相似变换）', '{f:tps_min:1}–{f:tps_max:1} mm surface', '表面 {f:tps_min:1}–{f:tps_max:1} mm'],
        ['Risk', '风险', 'misses local shape', '忽略局部形状', 'extrapolation away from bone', '远离骨表面处外推'], ['Data', '数据', 'bone surfaces', '骨表面', 'bone surfaces (+ insertion areas)', '骨表面（+ 止点区域）']]),
      choice: L('TPS reduces surface error ~3× at negligible cost; joint centres still checked independently.', '薄板样条以可忽略的成本将表面误差降低约 3 倍；关节中心仍单独检查。'), experiment: L('Moment arms from both vs ultrasound/MRI-derived moment arms.', '两者的力臂与超声/MRI 推导的力臂对比。') } },
    { compare: { title: L('Motion: direct pose estimation vs anatomically constrained IK', '运动：直接姿态估计 vs 解剖约束逆运动学'), a: L('3-D keypoints as pose', '以三维关键点作为姿态'), b: L('Marker augmentation + IK with joint limits (chosen)', '标记点增强 + 含关节限位的逆运动学（采用）'),
      rows: ROWS_C([['Output', '输出', 'joint positions', '关节位置', 'joint angles consistent with the skeleton', '与骨骼一致的关节角'], ['Constraint', '约束', 'none (bone lengths vary)', '无（骨长变化）', 'fixed bone geometry, joint ranges', '固定骨几何、关节范围'],
        ['Needs', '需求', 'cameras', '相机', 'cameras + scaled model', '相机 + 缩放模型']]),
      choice: L('Deformation needs rigid bones and joint angles.', '形变需要刚性骨骼与关节角。'), experiment: L('Knee/hip angle RMSE of both vs marker mocap of the same trials.', '两者与同试次标记点动作捕捉对比膝/髋角均方根误差。') } },
    { compare: { title: L('Muscle force: EMG-driven vs optimization-based', '肌肉力：肌电驱动 vs 基于优化'), a: L('Static optimization', '静态优化'), b: L('EMG-informed, calibrated (proposed)', '肌电驱动并标定（拟采用）'),
      rows: ROWS_C([['Input', '输入', 'kinematics + external loads', '运动学 + 外力', 'kinematics + EMG + moments', '运动学 + 肌电 + 力矩'], ['Strength', '优点', 'no EMG needed', '无需肌电', 'captures co-contraction', '可表达共收缩'],
        ['Weakness', '缺点', 'misses co-contraction', '无法表达共收缩', 'needs MVC + calibration trials', '需要 MVC 与标定试次']]),
      choice: L('Deformation under co-contraction is a core question → EMG-informed.', '共收缩下的形变是核心问题 → 采用肌电驱动。'), experiment: L('Held-out isometric moments from both vs dynamometer.', '两者在留出等长力矩上与测力计对比。') } },
    { compare: { title: L('Deformation: geometric vs FEM; full-order vs reduced / learned', '形变：几何 vs 有限元；全阶 vs 降阶 / 学习'), a: L('Geometric (implemented)', '几何（已实现）'), b: L('FEM (implemented) → surrogate (proposed)', '有限元（已实现）→ 代理（拟建）'),
      rows: ROWS_C([['Captures', '可表达', 'attachments, volume', '附着、体积', 'active stress, incompressibility, contact', '主动应力、不可压缩、接触'], ['Cost', '成本', '6 ms/frame', '每帧 6 ms', '≈ 20 s/state (8 cores) → ms with surrogate', '约 20 秒/状态（8 核）→ 代理可达毫秒级'],
        ['Data', '数据', 'surface + transforms', '表面 + 变换', 'materials, fibres; many states for surrogate', '材料、纤维；代理需大量状态']]),
      choice: L('Keep both: A for real-time display and checks, B for mechanics; surrogate only after independent validation of B.', '两者并存：A 用于实时显示与检查，B 用于力学；仅在 B 经独立验证后再建代理。'), experiment: L('Surface/thickness error of A, B and surrogate vs ultrasound and multi-pose MRI.', 'A、B 与代理的表面/厚度误差与超声和多体位 MRI 对比。') } }] },

  { id: 'r5', num: '5', title: L('Datasets, training and experimental design', '数据集、训练与实验设计'), blocks: [
    { table: { head: [L('Dataset', '数据集'), L('Content', '内容'), L('Access', '获取'), L('Role', '用途')], rows: [
      [L('UM lower-limb MRI (doi:10.22452/RD/5T6TZ7)', 'UM 下肢 MRI（doi:10.22452/RD/5T6TZ7）'), L('1 subject, 3 T, 6 contrasts, 67 labelled structures', '1 名受试者，3 T，6 种对比度，67 个标注结构'), L('public, CC0', '公开，CC0'), L('anatomy, benchmark (in use)', '解剖、基准（使用中）')],
      [L('OpenCap public examples', 'OpenCap 公开示例'), L('processed IK, markers, videos (no calibration for the used session)', '处理后的逆运动学、标记点、视频（所用会话无标定）'), L('public API', '公开 API'), L('motion (in use, cross-subject)', '运动（使用中，跨受试者）')],
      [L('UCI EMG Lower Limb (doi:10.24432/C5ZW3P)', 'UCI 下肢肌电（doi:10.24432/C5ZW3P）'), L('22 subjects, 4 sEMG + goniometer', '22 名受试者，4 路表面肌电 + 测角仪'), L('public, CC BY 4.0', '公开，CC BY 4.0'), L('EMG (in use, cross-subject)', '肌电（使用中，跨受试者）')],
      [L('OpenCap validation data (SimTK)', 'OpenCap 验证数据（SimTK）'), L('video + mocap + EMG + force plates', '视频 + 动作捕捉 + 肌电 + 测力台'), L('registration required', '需注册'), L('video-IK and EMG-force validation (no MRI)', '视频逆运动学与肌电-力验证（无 MRI）')],
      [L('Stansfield et al. worked example', 'Stansfield 等示例'), L('MRI + static mocap; dynamic data on request', 'MRI + 静态动作捕捉；动态数据需申请'), L('partly public', '部分公开'), L('method reference', '方法参考')],
      [L('Planned pilot (N = 5)', '计划试点（N = 5）'), L('same-session MRI, video, mocap, sEMG+MVC, ultrasound, dynamometer', '同次采集 MRI、视频、动作捕捉、表面肌电+MVC、超声、测力计'), L('ethics approval needed', '需伦理审批'), L('subject-specific validation', '受试者特异验证')]] } },
    { list: [L('Annotations: tendon/aponeurosis labels, insertion areas (ultrasound-guided), landmark sets, EMG channel maps — model-assisted with expert review.', '标注：肌腱/腱膜标签、止点区域（超声引导）、标志点集、肌电通道映射——模型辅助并经专家审核。'),
      L('Quality assurance: voxel-exact conversion checks, laterality from coordinates, spectral EMG checks, trigger verification, mesh watertightness/topology.', '质量保证：逐体素转换核对、由坐标判断左右侧、肌电频谱检查、触发核验、网格水密性/拓扑。'),
      L('Splits: strictly subject-level (leave-subject-out); no frame- or trial-level mixing across splits.', '数据划分：严格按受试者（留一受试者）；不同划分之间不混用帧或试次。'),
      L('Pretrained use only in the PoC (MuscleMap, pose estimators). No neural network is trained for V1.', 'PoC 仅使用预训练模型（MuscleMap、姿态估计器）。V1 不训练任何神经网络。')] },
    { h: L('Future learned surrogate (only after FEM validation)', '未来的学习代理（仅在有限元验证之后）') },
    { table: { head: [L('Item', '项目'), L('Specification', '规格')], rows: [
      [L('Inputs', '输入'), L('joint angles, activation per muscle, shape code (PCA of the subject’s meshes)', '关节角、各肌肉激活、形状编码（受试者网格的 PCA）')],
      [L('Targets', '目标'), L('FEM nodal displacements on a shared template topology', '共享模板拓扑上的有限元节点位移')],
      [L('Data generation', '数据生成'), L('Latin-hypercube sampling of pose × activation × material priors; ≈ 2,000 states per subject on HPC', '对姿态 × 激活 × 材料先验做拉丁超立方采样；每名受试者在 HPC 上约 2,000 个状态')],
      [L('Losses / constraints', '损失 / 约束'), L('vertex L2 + volume penalty + attachment penalty; no dense dynamic labels assumed', '顶点 L2 + 体积惩罚 + 附着惩罚；不假设有密集动态标注')],
      [L('Validation', '验证'), L('held-out FEM states (verification) and same-subject ultrasound / multi-pose MRI (validation)', '留出的有限元状态（数值验证）与同一受试者的超声 / 多体位 MRI（验证）')]] } },
    { table: { head: [L('Experiment', '实验'), L('Compared', '对比'), L('Purpose', '目的')], rows: [
      [L('Baselines', '基线'), L('generic scaled model; geometric deformation', '通用缩放模型；几何形变'), L('show the value of personalization and mechanics', '体现个体化与力学建模的价值')],
      [L('Ablations', '消融'), L('TPS on/off; MRI hip centre on/off; fibre prior vs DTI; contact on/off; material priors', '薄板样条开/关；MRI 髋中心开/关；纤维先验 vs DTI；接触开/关；材料先验'), L('attribute errors to components', '将误差归因到各组件')],
      [L('Independent validation', '独立验证'), L('ultrasound thickness/pennation, dynamometer moments, multi-pose MRI surfaces', '超声厚度/羽状角、测力计力矩、多体位 MRI 表面'), L('in-vivo claims', '在体结论')]] } }] },

  { id: 'r6', num: '6', title: L('Metrics, technical risks and solutions', '指标、技术风险与解决方案'), blocks: [
    { p: L('Acceptance values below are PROPOSED thresholds; achieved values of the current PoC are shown separately on the demo page.', '以下验收值为拟定阈值；当前 PoC 的实际结果在演示页单独列出。') },
    { table: { head: [L('Challenge', '挑战'), L('Root cause', '根本原因'), L('Impact', '影响'), L('Mitigation', '缓解措施'), L('Conditions', '所需条件'), L('Evaluation → acceptance', '评估 → 验收')], rows: [
      [L('Tendon / aponeurosis geometry', '肌腱 / 腱膜几何'), L('not labelled by pretrained models', '预训练模型未标注'), L('wrong load paths in FEM', '有限元载荷路径错误'), L('semi-automatic labels + region model', '半自动标注 + 区域模型'), L('expert time', '专家时间'), L('Dice vs expert → ≥ 0.75', '与专家 Dice → ≥ 0.75')],
      [L('Cross-subject data', '跨受试者数据'), L('no public same-subject multimodal set', '无公开同一受试者多模态数据'), L('no subject-specific validation', '无法进行受试者特异验证'), L('pilot acquisition on one trigger', '共享触发的试点采集'), L('ethics, MRI + lab', '伦理、MRI + 实验室'), L('clock offset → < 2 ms', '时钟偏移 → < 2 ms')],
      [L('FEM robustness at full activation', '完全激活时的有限元鲁棒性'), L('under-constrained isolated muscle', '孤立肌肉约束不足'), L('no states at a = 1', '无 a = 1 的状态'), L('aponeurosis attachments, neighbour contact', '腱膜附着、相邻接触'), L('multi-muscle labels', '多肌肉标注'), L('converged a = 0–1, min det F > 0.2', 'a = 0–1 收敛，最小 det F > 0.2')],
      [L('Material parameters', '材料参数'), L('no mechanical data', '无力学数据'), L('force/shape bias', '力/形状偏差'), L('inverse FEM on ultrasound + force', '基于超声 + 力的逆有限元'), L('ultrasound, dynamometer', '超声、测力计'), L('thickness error → ≤ inter-session variability', '厚度误差 → ≤ 测试日间变异')],
      [L('Knee kinematics', '膝关节运动学'), L('1-DOF generic joint', '单自由度通用关节'), L('tibial rotation error 12°', '胫骨旋转误差 12°'), L('multi-pose MRI kinematics', '多体位 MRI 运动学'), L('2–3 MRI poses', '2–3 个 MRI 体位'), L('MRI-pose residual → < 3 mm / 3°', 'MRI 体位残差 → < 3 mm / 3°')],
      [L('Real-time display', '实时显示'), L('FEM cost', '有限元成本'), L('no interactive mechanics', '无交互式力学'), L('reduced-order / surrogate', '降阶 / 代理'), L('FEM state set', '有限元状态集'), L('held-out error < 2 mm; ≥ 30 fps laptop', '留出误差 < 2 mm；笔记本 ≥ 30 fps')]] } }] },

  { id: 'r7', num: '7', title: L('12-week PoC plan', '12 周 PoC 计划'), blocks: [
    { svg: 'gantt' },
    { p: L('The plan starts from the implemented V1 (anatomy, registration, motion transfer, EMG, both deformation models, web demo) and does not reschedule it. Ethics approval and MRI/lab access may not be obtainable within 12 weeks; P4–P5 then use public multimodal data (OpenCap validation set) and remain explicitly cross-subject for anatomy.',
      '本计划以已实现的 V1（解剖、配准、运动迁移、肌电、两种形变模型、网页演示）为起点，不重复排期。伦理审批与 MRI/实验室使用可能无法在 12 周内完成；届时 P4–P5 改用公开多模态数据（OpenCap 验证集），解剖部分仍明确为跨受试者。') },
    { table: { head: [L('Weeks', '周'), L('Milestone', '里程碑'), L('Acceptance test', '验收测试')], rows: [
      [L('2', '2'), L('protocol + ethics submitted; tendon labels drafted', '方案与伦理已提交；肌腱标注初稿'), L('submission receipt; label QA', '提交回执；标注质控')],
      [L('4', '4'), L('tendon/aponeurosis meshes; multi-muscle FEM assembled', '肌腱/腱膜网格；多肌肉有限元装配完成'), L('Dice ≥ 0.75; FEM runs at a = 0.2', 'Dice ≥ 0.75；a = 0.2 可运行')],
      [L('6', '6'), L('FEM a = 1.0 with contact; knee axial DOF', '含接触的有限元 a = 1.0；膝轴向自由度'), L('ΔV < 1 %, 0 inverted, penetration < 0.5 mm', 'ΔV < 1 %，0 反转，穿透 < 0.5 mm')],
      [L('8', '8'), L('EMG-driven force on public data; pilot acquisition (if approved)', '公开数据上的肌电驱动力；试点采集（若获批）'), L('moment RMS < 20 %; sync < 2 ms', '力矩均方根 < 20 %；同步 < 2 ms')],
      [L('10', '10'), L('FEM state set + reduced-order model; same-subject integration', '有限元状态集 + 降阶模型；同一受试者整合'), L('held-out error < 2 mm', '留出误差 < 2 mm')],
      [L('12', '12'), L('validation report; web demo v2; laptop benchmark', '验证报告；网页演示 v2；笔记本基准测试'), L('ultrasound thickness check; ≥ 30 fps measured', '超声厚度检验；实测 ≥ 30 fps')]] } },
    { table: { head: [L('Resource', '资源'), L('PoC estimate', 'PoC 估算')], rows: [
      [L('Personnel', '人员'), L('≈ 37 person-weeks: imaging/ML 12, biomechanics/FEM 12, software 6, frontend 2.4, expert 1.2, acquisition/annotation 3.6', '约 37 人·周：影像/机器学习 12、生物力学/有限元 12、软件 6、前端 2.4、专家 1.2、采集/标注 3.6')],
      [L('Compute', '计算'), L('≈ 885 CPU core-hours (2,000 multi-muscle FEM states, extrapolated 10× from the measured single-VL cost), ≈ 20 GPU-hours, 0.5 TB', '约 885 CPU 核时（2,000 个多肌肉有限元状态，按实测单块 VL 成本外推 10 倍），约 20 GPU 小时，0.5 TB')],
      [L('Budget', '预算'), L('≈ 56k / 74k / 94k EUR (low / expected / high), of which direct expenses ≈ 5k / 8k / 13k; illustrative rates', '约 56k / 74k / 94k 欧元（低 / 预期 / 高），其中直接支出约 5k / 8k / 13k；示意单价')],
      [L('Main risks', '主要风险'), L('ethics delay (→ public data), FEM convergence (→ simpler contact, smaller steps), expert availability (→ model-assisted labels)', '伦理延期（→ 公开数据）、有限元收敛（→ 简化接触、减小步长）、专家可用性（→ 模型辅助标注）')]] } }] },

  { id: 'r8', num: '8', title: L('Concrete and verifiable engineering', '具体且可验证的工程实现'), blocks: [
    { table: { head: [L('Algorithm', '算法'), L('Problem', '问题'), L('Input → output', '输入 → 输出'), L('Mechanism', '机制'), L('Experiment', '实验'), L('Metric', '指标')], rows: [
      [L('Segmentation', '分割'), L('label muscles and bones', '标注肌肉与骨骼'), L('MRI → label map', 'MRI → 标签图'), L('pretrained 2-D UNet, lossless reorientation', '预训练二维 UNet，无损重定向'), L('vs expert labels; degradation', '与专家标注对比；降质'), L('Dice, HD95, ASSD')],
      [L('Surface reconstruction', '表面重建'), L('watertight anatomy in mm', '毫米级水密解剖'), L('labels → VTP', '标签 → VTP'), L('discrete Flying Edges + windowed sinc', '离散 Flying Edges + 窗口 sinc'), L('vs published STL; topology', '与公开 STL 对比；拓扑'), L('surface distance, Euler χ', '表面距离、欧拉示性数')],
      [L('Personalization', '个体化'), L('generic → subject anatomy', '通用 → 受试者解剖'), L('bones → frames, paths', '骨骼 → 坐标系、路径'), L('similarity ICP + TPS, sphere fit', '相似变换 ICP + 薄板样条、球面拟合'), L('hold-out points; landmarks', '留出点；标志点'), L('mm')],
      [L('Inverse kinematics', '逆运动学'), L('pose from markers', '由标记点得到姿态'), L('markers → q(t)', '标记点 → q(t)'), L('weighted least squares with joint limits', '含关节限位的加权最小二乘'), L('vs mocap (same subject)', '与动作捕捉对比（同一受试者）'), L('RMSE (°)', '均方根误差（°）')],
      [L('Activation', '激活'), L('EMG → mechanical drive', '肌电 → 机械驱动'), L('sEMG → a(t)', '表面肌电 → a(t)'), L('filters + first-order dynamics', '滤波 + 一阶动力学'), L('vs dynamometer (calibrated model)', '与测力计对比（标定模型）'), L('moment RMS (%)', '力矩均方根（%）')],
      [L('Geometric deformation', '几何形变'), L('fast pose-dependent shape', '快速的姿态相关形状'), L('surface + T(t) → V(t)', '表面 + T(t) → V(t)'), L('skinning + volume constraint', '蒙皮 + 体积约束'), L('vs FEM; ultrasound', '与有限元对比；超声'), L('mm, ΔV')],
      [L('FEM', '有限元'), L('activation-dependent mechanics', '激活相关的力学'), L('tets, fibres, a, BCs → V, F', '四面体、纤维、a、边界 → V、F'), L('hyperelastic active material, implicit solver', '超弹性主动材料、隐式求解器'), L('analytic beam; ultrasound', '解析梁；超声'), L('% error, mm')],
      [L('Surrogate (planned)', '代理（计划）'), L('real-time FEM-like shape', '实时类有限元形状'), L('(q, a, shape) → V', '(q, a, 形状) → V'), L('reduced basis / network trained on FEM', '在有限元上训练的降阶基 / 网络'), L('held-out states; ultrasound', '留出状态；超声'), L('mm, fps')]] } },
    { h: L('References (verified)', '参考文献（已核对）') },
    { list: [L('McKay et al., J Imaging 2024 — doi:10.3390/jimaging10110262 (MuscleMap)', 'McKay et al., J Imaging 2024 — doi:10.3390/jimaging10110262（MuscleMap）'),
      L('Delp et al., IEEE TBME 2007 — doi:10.1109/TBME.2007.901024; Seth et al., PLoS Comput Biol 2018 — doi:10.1371/journal.pcbi.1006223 (OpenSim)', 'Delp et al., IEEE TBME 2007 — doi:10.1109/TBME.2007.901024；Seth et al., PLoS Comput Biol 2018 — doi:10.1371/journal.pcbi.1006223（OpenSim）'),
      L('Rajagopal et al., IEEE TBME 2016 — doi:10.1109/TBME.2016.2586891', 'Rajagopal et al., IEEE TBME 2016 — doi:10.1109/TBME.2016.2586891'),
      L('Stansfield et al., PLoS Comput Biol 2026 — doi:10.1371/journal.pcbi.1014073', 'Stansfield et al., PLoS Comput Biol 2026 — doi:10.1371/journal.pcbi.1014073'),
      L('Uhlrich et al., PLoS Comput Biol 2023 — doi:10.1371/journal.pcbi.1011462 (OpenCap)', 'Uhlrich et al., PLoS Comput Biol 2023 — doi:10.1371/journal.pcbi.1011462（OpenCap）'),
      L('Blemker et al., J Biomech 2005 — doi:10.1016/j.jbiomech.2004.04.009; Choi & Blemker, PLoS One 2013 — doi:10.1371/journal.pone.0077576', 'Blemker et al., J Biomech 2005 — doi:10.1016/j.jbiomech.2004.04.009；Choi & Blemker, PLoS One 2013 — doi:10.1371/journal.pone.0077576'),
      L('Lloyd et al. 2012 (ArtiSynth) — doi:10.1007/8415_2012_126; Geuzaine & Remacle 2009 (Gmsh) — doi:10.1002/nme.2579', 'Lloyd et al. 2012（ArtiSynth）— doi:10.1007/8415_2012_126；Geuzaine & Remacle 2009（Gmsh）— doi:10.1002/nme.2579'),
      L('Thelen, J Biomech Eng 2003 — doi:10.1115/1.1531112; Pizzolato et al., J Biomech 2015 (CEINMS) — doi:10.1016/j.jbiomech.2015.09.021', 'Thelen, J Biomech Eng 2003 — doi:10.1115/1.1531112；Pizzolato et al., J Biomech 2015（CEINMS）— doi:10.1016/j.jbiomech.2015.09.021'),
      L('Bookstein, IEEE TPAMI 1989 — doi:10.1109/34.24792; Besl & McKay 1992 — doi:10.1109/34.121791; Umeyama 1991 — doi:10.1109/34.88573', 'Bookstein, IEEE TPAMI 1989 — doi:10.1109/34.24792；Besl & McKay 1992 — doi:10.1109/34.121791；Umeyama 1991 — doi:10.1109/34.88573'),
      L('Wang, Matcuk, Barbič, ACM TOG 2021 — doi:10.1145/3443703 (personalized anatomy from MRI)', 'Wang, Matcuk, Barbič, ACM TOG 2021 — doi:10.1145/3443703（基于 MRI 的个体化解剖）')] }] },
];
