// Research Proposal content (V3). Every text cell is a bilingual pair. {f:key:d} placeholders are filled from facts.json
// (actual project outputs); no result is typed in by hand. Thresholds written as "≥ …" / "< …" are PROPOSED targets.
// Inline links: [label](href). Evidence links point to the Exp Logs archive (../logs/#Exx).
export type L2 = { en: string; zh: string };
const L = (en: string, zh: string = en): L2 => ({ en, zh });  // zh defaults to en for language-neutral cells (units, symbols)
export type Block =
  | { p: L2 } | { h: L2; id?: string } | { list: L2[] } | { eq: string; note?: L2 }
  | { table: { head: L2[]; rows: L2[][] } } | { svg: 'arch' | 'gantt' } | { dyn: 'plan' | 'budget' }
  | { compare: Compare } | { card: [L2, L2][] } | { ev: string[] };
export interface Compare { title: L2; a: L2; b: L2; rows: [L2, L2, L2][]; choice: L2; experiment: L2 }
export interface Sec { id: string; num: string; title: L2; blocks: Block[] }

/** Old anchors (V2 r0–r8) → closest V3 anchor. */
export const LEGACY_ANCHORS: Record<string, string> = { r0: 'summary', r1: 'arch', r2: 'd2', r3: 'd3', r4: 'd4', r5: 'd5', r6: 'd6', r7: 'plan', r8: 'd1' };

const ROWS_C = (o: [string, string, string, string, string, string][]) => o.map(([ae, az, be, bz, ce, cz]) => [L(ae, az), L(be, bz), L(ce, cz)] as [L2, L2, L2]);
// decision-card row labels (shared by Q1–Q4)
const C = {
  alg: L('Algorithm', '算法'), inp: L('Concrete inputs', '具体输入'), out: L('Output representation and units', '输出表示与单位'),
  why: L('Why this choice', '选择理由'), ass: L('Assumptions', '假设'), rej: L('Experiment that could reject it', '可否证该选择的实验'),
  now: L('Implemented now', '当前实现'),
};

export const PROPOSAL: Sec[] = [
  // ------------------------------------------------------------------ summary
  { id: 'summary', num: '0', title: L('Summary', '摘要'), blocks: [
    { p: L('Goal: an individualized, multimodal muscle digital twin that reconstructs a subject’s musculoskeletal anatomy from imaging, drives it with that subject’s measured motion and muscle activation, predicts three-dimensional active muscle deformation, and is validated against independent measurements. The design is region-agnostic (any limb segment with imaging, kinematics and EMG); the implemented case is the right knee with the quadriceps, focused on the vastus lateralis (VL).',
      '目标：构建个体化多模态肌肉数字孪生——从影像重建受试者的肌骨解剖，用该受试者实测的运动与肌肉激活驱动，预测三维主动肌肉形变，并以独立测量进行验证。方法不依赖特定部位（任何具备影像、运动学与肌电的肢体节段均适用）；已实现的案例是右膝与股四头肌，重点为股外侧肌（VL）。') },
    { p: L('Implemented prototype (MRI-only, training-free): one public MRI case → pretrained segmentation (mean Dice {f:dice_mean:3} on {f:n_scored:0} structures) → surfaces and tetrahedral VL mesh → MRI-personalized OpenSim model → knee motion and EMG of other people (OpenCap squat; UCI seated extension) → attachment-aware geometric model and ArtiSynth FEM of the VL → browser playback. No neural network is trained. Motion and EMG are cross-subject transfer throughout.',
      '已实现原型（仅 MRI，无需训练）：单例公开 MRI → 预训练分割（{f:n_scored:0} 个结构平均 Dice {f:dice_mean:3}）→ 表面与 VL 四面体网格 → 基于 MRI 个体化的 OpenSim 模型 → 他人的膝关节运动与肌电（OpenCap 深蹲；UCI 坐姿伸膝）→ 考虑附着的几何模型与 VL 的 ArtiSynth 有限元 → 浏览器回放。不训练任何神经网络。运动与肌电全程为跨受试者迁移。') },
    { table: { head: [L('Layer', '层面'), L('Prototype (implemented)', '原型（已实现）'), L('Proposed validated system', '拟建立的验证系统')], rows: [
      [L('Anatomy', '解剖'), L('one MRI case; predicted muscles and bones; tendons from the published expert labels', '单例 MRI；预测的肌肉与骨骼；肌腱取自公开专家标注'), L('N subjects; refined muscle, tendon and aponeurosis labels; independent expert contours for evaluation', 'N 名受试者；修正的肌肉、肌腱与腱膜标注；以独立专家轮廓评估')],
      [L('Functional model', '功能模型'), L('similarity ICP + TPS onto MRI bones; image-derived hip centre (generic-model HJC error {f:hjc:1} mm)', '相似变换 ICP + 薄板样条映射到 MRI 骨骼；基于影像的髋关节中心（通用模型髋中心误差 {f:hjc:1} mm）'), L('subject knee kinematics from multi-pose MRI; ultrasound-confirmed insertions', '基于多体位 MRI 的受试者膝关节运动学；超声确认止点')],
      [L('Motion and EMG', '运动与肌电'), L('cross-subject: OpenCap squat (provided IK reproduced ≤ {f:ik_max:2}°), UCI synchronized goniometer + sEMG', '跨受试者：OpenCap 深蹲（提供的逆运动学复现 ≤ {f:ik_max:2}°），UCI 同步测角仪 + 表面肌电'), L('same-session calibrated video + mocap + sEMG (with MVC) + dynamometer on one trigger', '同次采集的标定视频 + 动作捕捉 + 表面肌电（含 MVC）+ 测力计，共享触发')],
      [L('Deformation', '形变'), L('geometric Model A; single-muscle FEM Model B (precomputed states and trajectory-driven runs, [E12](../logs/#E12), [E17](../logs/#E17))', '几何模型 A；单肌肉有限元模型 B（预计算状态与轨迹驱动计算，[E12](../logs/#E12)、[E17](../logs/#E17)）'), L('multi-muscle FEM with tendon/aponeurosis and sliding contact; calibrated materials; validated lookup or reduced model', '含肌腱/腱膜与滑移接触的多肌肉有限元；标定材料；经验证的查表或降阶模型')],
      [L('Validation', '验证'), L('segmentation vs published labels; landmarks; numerical verification', '分割与公开标注对比；标志点；数值验证'), L('ultrasound + dynamometry (+ multi-pose MRI) of the same subject; held-out actions, then held-out subjects', '同一受试者的超声 + 测力（+ 多体位 MRI）；先留出动作，再留出受试者')]] } }] },

  // ------------------------------------------------------------------ crosswalk
  { id: 'crosswalk', num: '↔', title: L('Crosswalk', '对照索引'), blocks: [
    { table: { head: [L('Assignment item', '任务要求'), L('Answered in', '对应位置')], rows: [
      [L('Question 1 — anatomical reconstruction (CT/MRI)', '问题 1——解剖重建（CT/MRI）'), L('[Q1](#q1) · [D3](#d3)')],
      [L('Question 2 — multimodal fusion and motion driving', '问题 2——多模态融合与运动驱动'), L('[Q2](#q2) · [D2](#d2)')],
      [L('Question 3 — biomechanical muscle deformation', '问题 3——生物力学肌肉形变'), L('[Q3](#q3) · [D3](#d3) · [D4](#d4)')],
      [L('Question 4 — validation and generalization', '问题 4——验证与泛化'), L('[Q4](#q4) · [D6](#d6)')],
      [L('Deliverable 1 — overall architecture and core algorithms', '交付 1——总体架构与核心算法'), L('[Architecture](#arch) · [D1](#d1)', '[架构](#arch) · [D1](#d1)')],
      [L('Deliverable 2 — multimodal processing, registration, fusion', '交付 2——多模态处理、配准与融合'), L('[D2](#d2)')],
      [L('Deliverable 3 — reconstruction and deformation (equations)', '交付 3——重建与形变（公式）'), L('[D3](#d3)')],
      [L('Deliverable 4 — model selection and alternatives', '交付 4——模型选择与备选方案'), L('[D4](#d4)')],
      [L('Deliverable 5 — datasets, training, experimental design', '交付 5——数据集、训练与实验设计'), L('[D5](#d5)')],
      [L('Deliverable 6 — metrics, risks, solutions', '交付 6——指标、风险与解决方案'), L('[D6](#d6)')],
      [L('Deliverable 7 — 8–12-week PoC plan and resources', '交付 7——8–12 周 PoC 计划与资源'), L('[D7](#d7) · [plan](#plan) · [budget](#budget)', '[D7](#d7) · [计划](#plan) · [预算](#budget)')]] } },
    { table: { head: [L('Former homepage section', '原首页章节'), L('New home', '新位置')], rows: [
      [L('Demo', '演示'), L('[Home](../) — one animated knee/VL result', '[首页](../)——单一动画膝关节/VL 结果')],
      [L('Anatomy', '解剖'), L('[Q1](#q1); evidence [E02](../logs/#E02)–[E07](../logs/#E07)', '[Q1](#q1)；证据 [E02](../logs/#E02)–[E07](../logs/#E07)')],
      [L('Fusion', '融合'), L('[Q2](#q2); evidence [E08](../logs/#E08)–[E10](../logs/#E10)', '[Q2](#q2)；证据 [E08](../logs/#E08)–[E10](../logs/#E10)')],
      [L('Deformation', '形变'), L('[Q3](#q3); evidence [E11](../logs/#E11), [E12](../logs/#E12), [E16](../logs/#E16)–[E20](../logs/#E20)', '[Q3](#q3)；证据 [E11](../logs/#E11)、[E12](../logs/#E12)、[E16](../logs/#E16)–[E20](../logs/#E20)')],
      [L('Validation', '验证'), L('[Q4](#q4); evidence [E21](../logs/#E21)', '[Q4](#q4)；证据 [E21](../logs/#E21)')],
      [L('Management', '项目管理'), L('[Plan](#plan) · [Budget](#budget)', '[计划](#plan) · [预算](#budget)')]] } }] },

  // ------------------------------------------------------------------ architecture
  { id: 'arch', num: 'A', title: L('System architecture', '系统架构'), blocks: [
    { svg: 'arch' },
    { p: L('Offline (per subject, on HPC): observed inputs are converted into versioned assets with explicit frames and units, and the mechanics are solved for the joint-angle × activation domain that the observed trajectories actually visit. Online (browser): playback only — pose q(t) and activation a(t) select or interpolate solved states inside the covered domain of one model variant; nothing is simulated or inferred in the browser. Validation references (green) never enter fitting.',
      '离线（每名受试者，在 HPC 上）：观测输入被转换为带明确坐标系与单位的版本化资产，并针对观测轨迹实际覆盖的关节角 × 激活域求解力学。在线（浏览器）：仅做回放——姿态 q(t) 与激活 a(t) 在同一模型变体的覆盖域内选择或插值已求解状态；浏览器中不做任何仿真或推断。验证参考（绿色）从不参与拟合。') }] },

  // ------------------------------------------------------------------ Q1
  { id: 'q1', num: 'Q1', title: L('How is individualized anatomy reconstructed from CT/MRI?', '如何从 CT/MRI 重建个体化解剖？'), blocks: [
    { card: [
      [C.alg, L('CT route: bones by HU thresholding refined by a pretrained bone model (CT gives the best cortical geometry, weak muscle contrast). MRI route: muscles and bones from Dixon water/fat or T1 by a pretrained muscle-specific network, followed by semi-automatic expert refinement of thin structures. Combined route: rigid CT↔MRI registration on bone surfaces fuses CT bones with MRI muscles. All routes end in label-preserving surface reconstruction, tetrahedral meshing, a fibre prior and attachment patches.',
        'CT 路线：以 HU 阈值分割骨骼，再用预训练骨骼模型精化（CT 皮质骨几何最佳，肌肉对比度弱）。MRI 路线：用预训练的肌肉专用网络从 Dixon 水/脂或 T1 图像分割肌肉与骨骼，再由专家半自动修正细小结构。联合路线：基于骨表面的 CT↔MRI 刚性配准，将 CT 骨骼与 MRI 肌肉融合。所有路线最终都进行保持标签的表面重建、四面体网格化、纤维先验与附着区域定义。')],
      [C.now, L('MRI-only: MuscleMap v1.4 (pretrained) on the Dixon-water volume after lossless canonical reorientation → discrete Flying Edges + windowed-sinc surfaces → Gmsh tetrahedra → Laplace fibre prior → proximity-based attachment patches ([E05](../logs/#E05)–[E07](../logs/#E07), [E19](../logs/#E19)).',
        '仅 MRI：在无损规范重定向后的 Dixon 水像上运行 MuscleMap v1.4（预训练）→ 离散 Flying Edges + 窗口 sinc 表面 → Gmsh 四面体 → 拉普拉斯纤维先验 → 基于邻近度的附着区域（[E05](../logs/#E05)–[E07](../logs/#E07)、[E19](../logs/#E19)）。')],
      [C.inp, L('MRI volume (NIfTI int16 + affine, RAS mm); optional CT (HU); published expert labels for tendons/ligaments (reference annotation); generic OpenSim attachment points (transferred by TPS).',
        'MRI 体数据（NIfTI int16 + 仿射，RAS mm）；可选 CT（HU）；公开的肌腱/韧带专家标注（参考标注）；通用 OpenSim 附着点（经薄板样条迁移）。')],
      [C.out, L('label map on the image grid (uint16); watertight triangle surfaces (LPS, mm); tetrahedral mesh (m); one fibre unit vector per element; attachment node sets — every structure tagged predicted / expert-labelled / transferred / hybrid.',
        '影像网格上的标签图（uint16）；水密三角表面（LPS，mm）；四面体网格（m）；每单元一个纤维单位向量；附着节点集——每个结构标注为预测 / 专家标注 / 迁移 / 混合。')],
      [C.why, L('No labelled data exist for a new subject; a muscle-specific pretrained model separates the quadriceps heads; FEM needs topologically clean, watertight surfaces.', '新受试者没有标注数据；肌肉专用预训练模型能区分股四头肌各头；有限元需要拓扑干净的水密表面。')],
      [C.ass, L('orientation from the affine, not from file or series names; 1.2 mm voxels → partial volume at thin boundaries; adherent boundaries (VL–VI) are ambiguous; tendons and aponeuroses are not predicted.', '方向取自仿射矩阵，而非文件或序列名称；1.2 mm 体素 → 细边界存在部分容积效应；相邻贴合边界（VL–VI）存在歧义；肌腱与腱膜不在预测范围内。')],
      [C.rej, L('Score VL/VI/RF surfaces against independent expert contours (second rater, held-out slices): if surface Dice at 2 mm or attachment-landmark distance is outside the inter-rater band, the automatic route is rejected as FEM input and refinement becomes mandatory.', '以独立专家轮廓（第二评分者、留出切片）评估 VL/VI/RF 表面：若 2 mm 容差表面 Dice 或附着标志点距离超出评分者间一致性范围，则拒绝将自动路线作为有限元输入，必须进行修正。')]] },
    { h: L('Provenance classes in the anatomy', '解剖中的来源类别') },
    { table: { head: [L('Class', '类别'), L('Structures here', '本项目中的结构'), L('Source', '来源'), L('May be scored as prediction?', '能否作为预测评分？')], rows: [
      [L('Predicted', '预测'), L('{f:n_scored:0} scored muscles and bones', '{f:n_scored:0} 个已评分的肌肉与骨骼'), L('MuscleMap on this MRI', '本 MRI 上的 MuscleMap'), L('yes, against expert labels', '可以，与专家标注对比')],
      [L('Expert-labelled', '专家标注'), L('quadriceps tendon, patellar ligament, ligaments, cartilage, menisci', '股四头肌腱、髌韧带、韧带、软骨、半月板'), L('published reference segmentation', '公开参考分割'), L('no — reference only', '不能——仅作参考')],
      [L('Transferred', '迁移'), L('attachment points, wrap surfaces, muscle paths', '附着点、包裹面、肌肉路径'), L('generic OpenSim model via TPS', '经薄板样条的通用 OpenSim 模型'), L('only against image landmarks', '仅与影像标志点对比')],
      [L('Hybrid display', '混合显示'), L('predicted muscles + expert tendons in one scene', '同一场景中预测肌肉 + 专家肌腱'), L('composition', '组合'), L('no — display only', '不能——仅用于显示')]] } },
    { p: L('A mesh derived from the reference labels is never scored against that reference as if it were a prediction; the agreement of our reference-derived surfaces with the published STL (median {f:stl_median:2} mm) is a consistency check of the surface pipeline only.',
      '由参考标注生成的网格绝不会作为预测与该参考对比评分；我们由参考生成的表面与公开 STL 的一致性（中位 {f:stl_median:2} mm）只是表面流程的一致性检查。') },
    { h: L('Geometry handling', '几何处理') },
    { list: [
      L('Physical orientation and spacing: voxel-exact DICOM→NIfTI conversion checked against the stitched volumes; LPS/RAS handled explicitly; laterality decided from coordinates and anatomy ([E04](../logs/#E04)).', '物理方向与间距：DICOM→NIfTI 转换与拼接体数据逐体素核对；显式处理 LPS/RAS；左右侧由坐标与解剖判定（[E04](../logs/#E04)）。'),
      L('Label compatibility: a mapping table between model and reference labels; merged labels (e.g. EDL+EHL) scored as groups; partial-overlap labels (ilium vs hemipelvis) excluded and reported ([E03](../logs/#E03)).', '标签兼容：模型与参考标签之间的映射表；合并标签（如 EDL+EHL）按组评分；部分重叠标签（髂骨 vs 半骨盆）排除并报告（[E03](../logs/#E03)）。'),
      L('Partial volume and adherent boundaries: a ±1-voxel uncertainty band at shared muscle boundaries; overlaps resolved by explicit priority; boundary metrics reported separately from bulk overlap.', '部分容积与贴合边界：在相邻肌肉边界处设置 ±1 体素的不确定带；以显式优先级解决重叠；边界指标与整体重叠分开报告。'),
      L('Topology-preserving surfaces: discrete isosurfacing per label, non-shrinking smoothing, watertightness, Euler characteristic, self-intersections and component counts checked; multi-component reference structures are kept as annotated.', '保持拓扑的表面：逐标签离散等值面、不收缩平滑，检查水密性、欧拉示性数、自相交与连通分量数；多连通分量的参考结构按标注保留。')] },
    { h: L('Quality metrics', '质量指标') },
    { table: { head: [L('Metric', '指标'), L('Definition', '定义'), L('Unit', '单位')], rows: [
      [L('Dice / HD95'), L('volume overlap; 95th-percentile symmetric surface distance', '体积重叠；95 百分位对称表面距离'), L('– / mm')],
      [L('Surface Dice @τ', '表面 Dice @τ'), L('fraction of surface within τ (1–2 mm) of the reference surface', '距参考表面 τ（1–2 mm）以内的表面比例'), L('–')],
      [L('Attachment landmark distance', '附着标志点距离'), L('origin/insertion centroid vs expert landmark', '起止点质心与专家标志点之间的距离'), L('mm')],
      [L('Adjacency', '邻接关系'), L('contact graph matches expected anatomical neighbours', '接触图与预期解剖邻接一致'), L('count', '计数')],
      [L('Intersections', '相交'), L('fraction of vertices of A inside B', 'A 的顶点位于 B 内部的比例'), L('%')],
      [L('Side', '侧别'), L('structure on the anatomically correct side', '结构位于解剖学正确的一侧'), L('pass/fail', '通过/不通过')],
      [L('Muscle–tendon continuity', '肌-腱连续性'), L('gap between muscle surface and tendon at the junction', '肌肉表面与肌腱在连接处的间隙'), L('mm')]] } },
    { p: L('Thin tendons cannot be judged against the published labels alone: the two published reference versions already disagree (median Dice {f:ref_self_dice:3}, much lower for thin ligaments, [E04](../logs/#E04)). Their evaluation needs independent expert contours or landmarks.',
      '细小肌腱不能仅以公开标注评判：两个公开参考版本本身就不一致（中位 Dice {f:ref_self_dice:3}，细小韧带更低，[E04](../logs/#E04)）。对其评估需要独立的专家轮廓或标志点。') },
    { h: L('Semi-automatic refinement experiment on the existing case', '在现有案例上的半自动修正实验') },
    { p: L('An expert corrects VL, VI, RF and the quadriceps tendon on every fifth axial slice of the Dixon-water volume; model-guided propagation fills the slices in between. A second rater independently contours a held-out set of intermediate slices and five attachment landmarks. Outcome: surface Dice @1 mm, HD95 and landmark distance of automatic vs refined vs second rater, and annotation time per structure. The refinement is worth its cost only if it moves the VL–VI boundary into the inter-rater band.',
      '专家在 Dixon 水像上每隔五个轴位切片修正 VL、VI、RF 与股四头肌腱；中间切片由模型引导的传播填充。第二评分者独立勾画一组留出的中间切片与五个附着标志点。结果：自动、修正与第二评分者之间的 1 mm 表面 Dice、HD95、标志点距离，以及每个结构的标注时间。只有当修正把 VL–VI 边界带入评分者间一致性范围时，其成本才值得。') },
    { ev: ['E02', 'E03', 'E04', 'E05', 'E06', 'E07'] }] },

  // ------------------------------------------------------------------ Q2
  { id: 'q2', num: 'Q2', title: L('How are video, EMG and anatomy fused into one motion-driven model?', '如何将视频、肌电与解剖融合为一个运动驱动的模型？'), blocks: [
    { card: [
      [C.alg, L('Same-subject acquisition: ≥ 4 calibrated, hardware-synchronized cameras → 2-D keypoints with confidence (pretrained pose model) → confidence-weighted multi-view triangulation with temporal filtering → marker augmentation → anatomically constrained IK (joint limits) on the MRI-personalized model. EMG: band-pass, data-driven mains notch, rectification, envelope, MVC normalization → excitation e(t) → first-order activation dynamics a(t), with electromechanical delay modelled separately from clock offset.',
        '同一受试者采集：≥ 4 台标定且硬件同步的相机 → 带置信度的二维关键点（预训练姿态模型）→ 置信度加权的多视角三角化与时间滤波 → 标记点增强 → 在 MRI 个体化模型上进行含关节限位的解剖约束逆运动学。肌电：带通、数据驱动的工频陷波、整流、包络、MVC 归一化 → 兴奋 e(t) → 一阶激活动力学 a(t)；机电延迟与时钟偏移分开建模。')],
      [C.now, L('No same-subject data exist. OpenCap squat: video-derived markers and IK as provided by OpenCap; IK rerun from the provided markers, raw video not reprocessed (calibration unavailable). UCI seated extension: knee goniometer and sEMG recorded by one device clock. MRI case: anatomy only. All three are different people → cross-subject transfer ([E02](../logs/#E02), [E09](../logs/#E09), [E10](../logs/#E10)).',
        '目前没有同一受试者数据。OpenCap 深蹲：OpenCap 提供的视频推导标记点与逆运动学；由提供的标记点重算逆运动学，原始视频未重新处理（缺标定）。UCI 坐姿伸膝：膝关节测角仪与表面肌电由同一设备时钟记录。MRI 案例：仅解剖。三者为不同个体 → 跨受试者迁移（[E02](../logs/#E02)、[E09](../logs/#E09)、[E10](../logs/#E10)）。')],
      [C.inp, L('video (px, 60 Hz) + camera intrinsics/extrinsics; sEMG (mV, ≥ 1 kHz) with SENIAM placement and MVC trials; common TTL trigger; MRI-personalized musculoskeletal model.', '视频（px，60 Hz）+ 相机内外参；按 SENIAM 布置并含 MVC 试次的表面肌电（mV，≥ 1 kHz）；共享 TTL 触发；MRI 个体化肌骨模型。')],
      [C.out, L('q(t) in rad (degrees on display) on a common timeline (s); bone transforms T_b(t) (3×4, m); a(t) ∈ [0, 1] per muscle; reprojection residual (px); clock offset and drift (ms, ppm).', '统一时间轴（s）上的 q(t)（rad，显示为度）；骨骼变换 T_b(t)（3×4，m）；各肌肉 a(t) ∈ [0, 1]；重投影残差（px）；时钟偏移与漂移（ms、ppm）。')],
      [C.why, L('The deformation stage consumes rigid bones and joint angles; triangulated keypoints alone change bone lengths frame by frame.', '形变阶段需要刚性骨骼与关节角；仅三角化的关键点会逐帧改变骨长。')],
      [C.ass, L('hardware trigger available; electrode on the modelled muscle (VL), not a synergist; MVC achievable; skin-marker artefact smaller than the IK error target.', '具备硬件触发；电极位于建模的肌肉（VL）而非协同肌；能完成 MVC；皮肤标记点伪影小于逆运动学误差目标。')],
      [C.rej, L('Same-session marker mocap as reference: if video-IK knee-angle RMSE exceeds the proposed 5° target on held-out trials, or median reprojection error exceeds 10 px, the video route is rejected for driving the twin and mocap-IK is used instead.', '以同次采集的标记点动作捕捉为参考：若留出试次上视频逆运动学膝角均方根误差超过拟定的 5° 目标，或重投影误差中位数超过 10 px，则拒绝以视频路线驱动孪生，改用动作捕捉逆运动学。')]] },
    { h: L('Frames and time', '坐标系与时间') },
    { table: { head: [L('Quantity', '量'), L('Definition', '定义'), L('Estimation', '估计方法'), L('Unit', '单位')], rows: [
      [L('scanner → bone', '扫描仪 → 骨骼'), L('MRI voxel → LPS mm → bone surface', 'MRI 体素 → LPS mm → 骨表面'), L('affine; segmentation', '仿射；分割'), L('mm')],
      [L('bone → model body', '骨骼 → 模型体段'), L('MRI bone ↔ OpenSim body frame', 'MRI 骨骼 ↔ OpenSim 体坐标系'), L('similarity ICP + TPS', '相似变换 ICP + 薄板样条'), L('m')],
      [L('model → camera/world', '模型 → 相机/世界'), L('body frames ↔ lab frame', '体坐标系 ↔ 实验室坐标系'), L('IK on triangulated markers; markers on MRI-visible landmarks', '基于三角化标记点的逆运动学；标记点置于 MRI 可见标志处'), L('m')],
      [L('clock offset', '时钟偏移'), L('constant time shift between devices', '设备间的恒定时间差'), L('shared trigger; cross-correlation of an impulse event', '共享触发；冲击事件的互相关'), L('ms')],
      [L('drift', '漂移'), L('rate difference between device clocks', '设备时钟之间的速率差'), L('trigger at start and end', '开始与结束时的触发'), L('ppm')],
      [L('resampling', '重采样'), L('all streams to one timeline', '所有数据流统一到一条时间轴'), L('anti-aliased resampling to 100 Hz', '抗混叠重采样至 100 Hz'), L('Hz')],
      [L('electromechanical delay', '机电延迟'), L('physiological lag EMG onset → force onset', '肌电起始 → 力起始的生理延迟'), L('dynamometer force onset after offset removal; never absorbed into the clock offset', '去除偏移后由测力计力起始估计；绝不并入时钟偏移'), L('ms')]] } },
    { h: L('How q(t), a(t), attachments and material enter one model', 'q(t)、a(t)、附着与材料如何进入同一模型') },
    { list: [
      L('q(t) → forward kinematics of the personalized model → bone transforms → FEM boundary conditions: proximal patch fixed in the femur frame; distal aponeurosis tied to a target that follows the patellofemoral kinematics.', 'q(t) → 个体化模型的正运动学 → 骨骼变换 → 有限元边界条件：近端区域固定于股骨坐标系；远端腱膜系于随髌股运动学移动的目标。'),
      L('a(t) → active fibre stress of the muscle material. The activation filter is applied once (EMG pipeline); the solver receives a(t) directly as its excitation input.', 'a(t) → 肌肉材料的主动纤维应力。激活滤波只施加一次（在肌电流程中）；求解器直接以 a(t) 作为其兴奋输入。'),
      L('attachments → node sets from MRI patches (origin, insertion), checked against bone landmarks and the transferred muscle path.', '附着 → 来自 MRI 区域（起点、止点）的节点集，并与骨性标志点及迁移的肌肉路径核对。'),
      L('material → hyperelastic matrix + active fibre model with prior parameters, later calibrated on calibration trials only.', '材料 → 超弹性基质 + 主动纤维模型，采用先验参数，之后仅在标定试次上标定。')] },
    { p: L('Trial-peak-normalized EMG (as in the present UCI data) gives relative activation timing only; it cannot identify absolute muscle force. Force needs MVC normalization and calibration against dynamometer torque.',
      '按试次峰值归一化的肌电（如当前 UCI 数据）只提供相对激活时序，无法确定绝对肌肉力。力需要 MVC 归一化并以测力计力矩标定。') },
    { h: L('Error metrics', '误差指标') },
    { table: { head: [L('Metric', '指标'), L('Reference', '参考'), L('Unit', '单位')], rows: [
      [L('reprojection error', '重投影误差'), L('2-D keypoints vs reprojected 3-D points', '二维关键点 vs 三维点重投影'), L('px')],
      [L('independent kinematic error', '独立运动学误差'), L('same-session marker mocap', '同次采集标记点动作捕捉'), L('° RMSE')],
      [L('IK reproduction (present data)', '逆运动学复现（当前数据）'), L('provided OpenCap IK (consistency, not validation): ≤ {f:ik_max:2}°', 'OpenCap 提供的逆运动学（一致性，非验证）：≤ {f:ik_max:2}°'), L('°')],
      [L('clock offset', '时钟偏移'), L('shared impulse event', '共享冲击事件'), L('ms')],
      [L('activation → torque', '激活 → 力矩'), L('dynamometer, calibrated model, held-out trials', '测力计、标定模型、留出试次'), L('% RMS of peak', '% 峰值均方根')]] } },
    { ev: ['E02', 'E08', 'E09', 'E10', 'E17', 'E18'] }] },

  // ------------------------------------------------------------------ Q3
  { id: 'q3', num: 'Q3', title: L('How is biomechanical muscle deformation modelled?', '如何建模生物力学肌肉形变？'), blocks: [
    { table: { head: [L('Method', '方法'), L('Inputs', '输入'), L('Represented physics', '表达的物理'), L('Speed', '速度'), L('Failure modes', '失效模式'), L('Viable supervision', '可行的监督'), L('Use', '用途')], rows: [
      [L('Rigid animation', '刚体动画'), L('bone transforms', '骨骼变换'), L('none for soft tissue', '软组织无'), L('µs / frame', '微秒/帧'), L('no shape change; interpenetration', '无形状变化；穿插'), L('none', '无'), L('context layer', '背景层')],
      [L('Attachment-aware skinning (Model A, implemented)', '考虑附着的蒙皮（模型 A，已实现）'), L('surface, bone transforms, attachment field', '表面、骨骼变换、附着场'), L('attachment continuity, exact volume; no activation, no contact', '附着连续、精确体积；无激活、无接触'), L('ms / frame', '毫秒/帧'), L('no active bulging; cannot show isometric contraction', '无主动隆起；无法表达等长收缩'), L('geometric constraints only', '仅几何约束'), L('real-time fallback, baseline', '实时回退、基线')],
      [L('Pose/activation blend shapes or reduced basis', '姿态/激活混合形状或降阶基'), L('(q, a) → basis weights', '(q, a) → 基权重'), L('whatever the source states contain', '取决于源状态所含内容'), L('ms / frame', '毫秒/帧'), L('extrapolation outside the sampled domain; mixing model variants', '超出采样域外推；混用模型变体'), L('trusted FEM states or measured multi-pose shapes', '可信的有限元状态或实测多体位形状'), L('online playback', '在线回放')],
      [L('FEM (Model B, implemented for VL)', '有限元（模型 B，VL 已实现）'), L('tets, fibres, material, boundary conditions, a(t)', '四面体、纤维、材料、边界条件、a(t)'), L('hyperelasticity, near-incompressibility, active fibre stress, contact', '超弹性、近不可压缩、主动纤维应力、接触'), L('seconds–minutes / state, offline', '秒–分钟/状态，离线'), L('locking, element inversion under weak anchoring, boundary-condition sensitivity', '体积锁定、弱锚定下单元反转、边界条件敏感'), L('physics + sparse measurements for calibration', '物理 + 稀疏测量用于标定'), L('reference mechanics', '参考力学')],
      [L('Learned surrogate', '学习代理'), L('(q, a, shape code) → displacements', '(q, a, 形状编码) → 位移'), L('imitates its training states', '模仿其训练状态'), L('ms / frame', '毫秒/帧'), L('silent out-of-distribution errors', '分布外的隐性错误'), L('FEM states, then sparse measurements', '有限元状态，然后稀疏测量'), L('real-time only after validation', '仅在验证后用于实时')]] } },
    { card: [
      [C.alg, L('Full-order offline FEM as the reference: near-incompressible Mooney–Rivlin matrix + Blemker active fibre stress driven by a(t), proximal attachment patch, distal aponeurosis coupled to the kinematically prescribed insertion, optional bone and neighbour contact. Online: exact solved trajectory states, or a validated lookup/reduced model over solved states only when interactivity requires it.',
        '以全阶离线有限元为参考：近不可压缩 Mooney–Rivlin 基质 + 由 a(t) 驱动的 Blemker 主动纤维应力，近端附着区域，远端腱膜耦合到运动学给定的止点，可选骨与相邻肌肉接触。在线：使用精确求解的轨迹状态；仅在交互需要时，才在已求解状态上使用经验证的查表/降阶模型。')],
      [C.inp, L('tetrahedral mesh (m), fibre field (unit vectors), material parameters (Pa), attachment node sets, q(t) (rad), a(t) ∈ [0, 1].', '四面体网格（m）、纤维场（单位向量）、材料参数（Pa）、附着节点集、q(t)（rad）、a(t) ∈ [0, 1]。')],
      [C.out, L('nodal positions per state in the femur frame (m) with fixed topology; surface subset for display; per-state metrics: volume change (%), det F range, fibre stretch, tendon force (N).', '每个状态在股骨坐标系中的节点位置（m），拓扑固定；用于显示的表面子集；每状态指标：体积变化（%）、det F 范围、纤维伸长、肌腱力（N）。')],
      [C.why, L('Only mechanics separates the activation effect from the pose effect at matched posture; skinning cannot show isometric contraction; a surrogate is only as good as validated FEM.', '只有力学能在相同姿态下区分激活效应与姿态效应；蒙皮无法表达等长收缩；代理的质量取决于经验证的有限元。')],
      [C.ass, L('material and fibre directions are priors (no DTI, no mechanical tests); single muscle with approximate tendon; quasi-static states may differ between loading and unloading.', '材料与纤维方向为先验（无 DTI、无力学测试）；单块肌肉、肌腱为近似；准静态状态在加载与卸载之间可能不同。')],
      [C.rej, L('At three reproducible ultrasound sites, compare FEM belly-thickness change between rest and isometric contraction at two knee angles with held-out ultrasound: a difference beyond the measured test–retest repeatability rejects the material/boundary model.', '在三个可重复的超声位置，比较两个膝角下静息与等长收缩之间有限元肌腹厚度变化与留出的超声测量：差异超过实测的重测重复性即否定该材料/边界模型。')]] },
    { h: L('Which tissues actually deform or slide in the prototype', '原型中哪些组织真正形变或滑移') },
    { table: { head: [L('Tissue / interface', '组织 / 界面'), L('Behaviour', '行为'), L('Status', '状态')], rows: [
      [L('vastus lateralis', '股外侧肌'), L('deformable FEM, activation-driven', '可形变有限元，激活驱动'), L('implemented ([E12](../logs/#E12), [E17](../logs/#E17))', '已实现（[E12](../logs/#E12)、[E17](../logs/#E17)）')],
      [L('femur, patella, tibia', '股骨、髌骨、胫骨'), L('rigid bodies following the personalized kinematics', '随个体化运动学运动的刚体'), L('implemented', '已实现')],
      [L('other muscles', '其他肌肉'), L('rigid context layer (follows one bone), not deformation', '刚性背景层（跟随一块骨骼），不是形变'), L('display only', '仅显示')],
      [L('quadriceps tendon / aponeurosis', '股四头肌腱 / 腱膜'), L('rigid plate + springs to the insertion target (approximation)', '刚性板 + 弹簧连接到止点目标（近似）'), L('implemented', '已实现')],
      [L('VL–femur', 'VL–股骨'), L('normal contact with tangential freedom', '法向接触、切向自由'), L('tested ([E19](../logs/#E19))', '已测试（[E19](../logs/#E19)）')],
      [L('VL–VI', 'VL–VI'), L('passive obstacle, then deformable coupling', '被动障碍物，然后可形变耦合'), L('attempted ([E19](../logs/#E19))', '已尝试（[E19](../logs/#E19)）')],
      [L('fascia lata / ITB', '阔筋膜 / 髂胫束'), L('not modelled', '未建模'), L('planned', '计划中')]] } },
    { h: L('Validation without dense dynamic MRI', '没有密集动态 MRI 时的验证') },
    { table: { head: [L('Observable', '观测量'), L('Constrains', '可约束'), L('Cannot constrain', '无法约束')], rows: [
      [L('ultrasound thickness / pennation at fixed sites', '固定位置的超声厚度 / 羽状角'), L('local belly shape and fibre angle vs a and q', '局部肌腹形状与纤维角随 a、q 的变化'), L('the full 3-D field', '完整三维场')],
      [L('multi-pose static MRI contours', '多体位静态 MRI 轮廓'), L('passive shape at imaged poses; joint kinematics', '成像体位的被动形状；关节运动学'), L('active shape', '主动形状')],
      [L('dynamometer torque', '测力计力矩'), L('net joint moment (with moment arms)', '净关节力矩（结合力臂）'), L('distribution among muscles', '各肌肉之间的分配')],
      [L('sEMG', '表面肌电'), L('timing and relative activation', '时序与相对激活'), L('force without calibration', '未标定时的力')],
      [L('shear-wave elastography (optional)', '剪切波弹性成像（可选）'), L('local stiffness', '局部刚度'), L('active stress directly', '直接的主动应力')]] } },
    { ev: ['E11', 'E12', 'E16', 'E17', 'E18', 'E19', 'E20'] }] },

  // ------------------------------------------------------------------ Q4
  { id: 'q4', num: 'Q4', title: L('How is the twin validated and how does it generalize?', '孪生如何验证、如何泛化？'), blocks: [
    { table: { head: [L('Level', '层级'), L('Question', '问题'), L('In this project', '本项目中'), L('Status', '状态')], rows: [
      [L('1 Solver verification', '1 求解器验证'), L('are the equations solved correctly?', '方程是否被正确求解？'), L('beam vs analytic ({f:beam_err_pct:1} %); mesh and time-step convergence; volume conservation', '梁与解析解对比（{f:beam_err_pct:1} %）；网格与时间步收敛；体积守恒'), L('implemented', '已实现')],
      [L('2 Agreement with published pipeline outputs', '2 与公开流程输出的一致性'), L('do we reproduce what others computed?', '能否复现他人的计算结果？'), L('IK reproduction ≤ {f:ik_max:2}°; surfaces vs published STL {f:stl_median:2} mm', '逆运动学复现 ≤ {f:ik_max:2}°；表面与公开 STL {f:stl_median:2} mm'), L('implemented — not validation', '已实现——不是验证')],
      [L('3 Agreement with independent observations', '3 与独立观测的一致性'), L('does the twin match measurements not used to build it?', '孪生是否与未用于构建它的测量一致？'), L('segmentation vs expert labels (Dice {f:dice_mean:3}); same-subject ultrasound, mocap, dynamometer', '分割与专家标注对比（Dice {f:dice_mean:3}）；同一受试者的超声、动作捕捉、测力计'), L('anatomy only; rest planned', '仅解剖；其余计划中')],
      [L('4 Cross-subject generalization', '4 跨受试者泛化'), L('does it hold for unseen subjects, scanners, movements?', '对未见过的受试者、扫描仪、动作是否成立？'), L('held-out subjects', '留出受试者'), L('planned', '计划中')]] } },
    { table: { head: [L('Domain', '领域'), L('Observable', '观测量'), L('Reference', '参考'), L('Unit', '单位'), L('Split', '划分'), L('Uncertainty / target basis', '不确定性 / 目标依据')], rows: [
      [L('Anatomy', '解剖'), L('surfaces, attachment landmarks', '表面、附着标志点'), L('independent expert contours (2nd rater)', '独立专家轮廓（第二评分者）'), L('Dice, mm'), L('held-out slices → held-out subjects', '留出切片 → 留出受试者'), L('inter-rater variability; voxel size', '评分者间变异；体素尺寸')],
      [L('Kinematics', '运动学'), L('knee and hip angles', '膝、髋角'), L('same-session marker mocap', '同次采集标记点动作捕捉'), L('° RMSE'), L('held-out trials', '留出试次'), L('marker soft-tissue artefact', '标记点软组织伪影')],
      [L('Deformation', '形变'), L('VL thickness, pennation, cross-sectional area at reproducible sites', '可重复位置的 VL 厚度、羽状角、横截面积'), L('B-mode ultrasound; multi-pose MRI', 'B 超；多体位 MRI'), L('mm, °, mm²'), L('held-out loads/actions', '留出负荷/动作'), L('measured ultrasound test–retest repeatability; acquisition resolution', '实测超声重测重复性；采集分辨率')],
      [L('Physiology', '生理'), L('knee-extension torque; activation timing', '伸膝力矩；激活时序'), L('isokinetic dynamometer; sEMG', '等速测力计；表面肌电'), L('N·m, % RMS'), L('calibration trials vs held-out trials', '标定试次 vs 留出试次'), L('dynamometer accuracy; MVC repeatability', '测力计精度；MVC 重复性')]] } },
    { list: [
      L('Material and EMG-to-force parameters are fitted on calibration trials only; evaluation holds out loads and actions first, then subjects.', '材料与肌电-力参数仅在标定试次上拟合；评估先留出负荷与动作，再留出受试者。'),
      L('Repeat recordings (test–retest of the same subject) quantify measurement repeatability and are reported separately from subject-held-out tests.', '重复记录（同一受试者重测）用于量化测量重复性，与留出受试者的测试分开报告。'),
      L('Targets are justified from observed ultrasound repeatability or acquisition resolution, not chosen to be met.', '目标依据实测超声重复性或采集分辨率设定，而非为了达标而选择。'),
      L('Planned data strata (not available now): newly enrolled subjects (pilot N = 5, study N = 30), body-size strata, ≥ 2 scanners/sites, movements (isometric at 3 knee angles, seated extension, squat, gait).', '计划数据分层（目前不可用）：新招募受试者（试点 N = 5，研究 N = 30）、体型分层、≥ 2 台扫描仪/站点、动作（3 个膝角等长、坐姿伸膝、深蹲、步态）。')] },
    { card: [
      [C.alg, L('Four separated levels (above), each with its own paired observable and reference; numbers from different levels are never pooled into one accuracy claim.', '四个分开的层级（见上），各有配对的观测量与参考；不同层级的数字绝不合并为同一个精度结论。')],
      [C.now, L('Levels 1–2 for mechanics and kinematics; level 3 for anatomy only; browser read-back checks prove that the displayed surface equals the exported solver output ([E20](../logs/#E20), [E21](../logs/#E21)).', '力学与运动学达到层级 1–2；解剖达到层级 3；浏览器读回检查证明显示表面等于导出的求解器输出（[E20](../logs/#E20)、[E21](../logs/#E21)）。')],
      [C.rej, L('If the held-out-subject error exceeds the held-out-action error by more than the test–retest band, subject-specific calibration does not transfer and the generalization claim is withdrawn.', '若留出受试者误差超过留出动作误差的幅度大于重测范围，则受试者特异标定无法迁移，撤回泛化结论。')]] },
    { ev: ['E04', 'E06', 'E09', 'E12', 'E20', 'E21'] }] },

  // ------------------------------------------------------------------ D1
  { id: 'd1', num: 'D1', title: L('Architecture and core algorithms', '架构与核心算法'), blocks: [
    { p: L('Diagram: [System architecture](#arch). Interfaces are versioned files with explicit frames and units; each algorithm below names its problem, mechanism, verifying experiment and metric.', '示意图：[系统架构](#arch)。接口是带明确坐标系与单位的版本化文件；下表每个算法都给出其问题、机制、验证实验与指标。') },
    { table: { head: [L('Interface', '接口'), L('Representation', '数据表示'), L('Frame / units', '坐标系 / 单位')], rows: [
      [L('MRI volume', 'MRI 体数据'), L('NIfTI int16 + affine', 'NIfTI int16 + 仿射'), L('RAS mm (from DICOM LPS)', 'RAS mm（由 DICOM LPS 转换）')],
      [L('Label maps', '标签图'), L('NIfTI uint16 / layered uint8', 'NIfTI uint16 / 分层 uint8'), L('MRI voxel grid', 'MRI 体素网格')],
      [L('Surfaces', '表面网格'), L('VTP triangles, watertight', 'VTP 三角网格，水密'), L('LPS mm')],
      [L('Body frames', '体坐标系'), L('4×4 similarity + TPS controls', '4×4 相似变换 + 薄板样条控制点'), L('body m → LPS mm', '体坐标 m → LPS mm')],
      [L('Joint state q(t)', '关节状态 q(t)'), L('time series', '时间序列'), L('rad, s')],
      [L('Activation a(t)', '激活 a(t)'), L('time series per muscle', '每肌肉时间序列'), L('[0, 1], s')],
      [L('Tet mesh, fibres, attachments', '四面体网格、纤维、附着'), L('nodes, elements, unit vectors, node sets', '节点、单元、单位向量、节点集'), L('m (femur frame)', 'm（股骨坐标系）')],
      [L('Deformed states', '形变状态'), L('float32 positions, shared topology, (q, a, t) tags, model-variant id', 'float32 位置、共享拓扑、(q, a, t) 标签、模型变体编号'), L('femur frame m', '股骨坐标系 m')]] } },
    { table: { head: [L('Algorithm', '算法'), L('Problem', '问题'), L('Input → output', '输入 → 输出'), L('Mechanism', '机制'), L('Experiment', '实验'), L('Metric', '指标')], rows: [
      [L('Segmentation', '分割'), L('label muscles and bones', '标注肌肉与骨骼'), L('MRI → label map', 'MRI → 标签图'), L('pretrained 2-D UNet, lossless reorientation', '预训练二维 UNet，无损重定向'), L('vs expert labels; degradation', '与专家标注对比；降质'), L('Dice, HD95')],
      [L('Surface reconstruction', '表面重建'), L('watertight anatomy', '水密解剖'), L('labels → surfaces', '标签 → 表面'), L('discrete Flying Edges + windowed sinc', '离散 Flying Edges + 窗口 sinc'), L('topology; consistency with published STL', '拓扑；与公开 STL 一致性'), L('mm, Euler χ', 'mm、欧拉示性数')],
      [L('Personalization', '个体化'), L('generic → subject model', '通用 → 受试者模型'), L('bones → frames, paths', '骨骼 → 坐标系、路径'), L('similarity ICP + TPS, sphere fit', '相似变换 ICP + 薄板样条、球面拟合'), L('hold-out points; landmarks', '留出点；标志点'), L('mm')],
      [L('Inverse kinematics', '逆运动学'), L('pose from markers', '由标记点求姿态'), L('markers → q(t)', '标记点 → q(t)'), L('weighted least squares with joint limits', '含关节限位的加权最小二乘'), L('vs mocap (same subject)', '与动作捕捉对比（同一受试者）'), L('° RMSE')],
      [L('Activation', '激活'), L('EMG → mechanical drive', '肌电 → 机械驱动'), L('sEMG → a(t)', '表面肌电 → a(t)'), L('filters + first-order dynamics', '滤波 + 一阶动力学'), L('vs dynamometer (calibrated)', '与测力计对比（标定）'), L('% RMS')],
      [L('Geometric deformation', '几何形变'), L('fast pose-dependent shape', '快速的姿态相关形状'), L('surface + T(t) → V(t)', '表面 + T(t) → V(t)'), L('attachment-aware skinning + volume constraint', '考虑附着的蒙皮 + 体积约束'), L('vs FEM; ultrasound', '与有限元对比；超声'), L('mm, ΔV')],
      [L('FEM', '有限元'), L('activation- and pose-dependent mechanics', '激活与姿态相关的力学'), L('tets, fibres, a(t), q(t) → V(t)', '四面体、纤维、a(t)、q(t) → V(t)'), L('hyperelastic active material, implicit integration', '超弹性主动材料、隐式积分'), L('analytic beam; convergence; ultrasound', '解析梁；收敛；超声'), L('%, mm')],
      [L('State lookup (online)', '状态查表（在线）'), L('real-time display of solved mechanics', '实时显示已求解力学'), L('(q, a, t) → V'), L('exact states or validated interpolation inside the covered domain', '精确状态或覆盖域内经验证的插值'), L('withheld FEM states; worst transitions', '留出有限元状态；最差过渡'), L('mm, fps')]] } }] },

  // ------------------------------------------------------------------ D2
  { id: 'd2', num: 'D2', title: L('Multimodal processing, registration and fusion', '多模态处理、配准与融合'), blocks: [
    { p: L('Design rationale and error metrics: [Q2](#q2). Processing steps and their status:', '设计依据与误差指标见 [Q2](#q2)。处理步骤及状态：') },
    { table: { head: [L('Step', '步骤'), L('Method', '方法'), L('Output', '输出'), L('Status', '状态')], rows: [
      [L('MRI preprocessing', 'MRI 预处理'), L('dcm2niix; voxel-exact check; lossless reorientation', 'dcm2niix；逐体素核对；无损重定向'), L('verified NIfTI + provenance', '经核对的 NIfTI + 来源记录'), L('implemented', '已实现')],
      [L('Video motion', '视频运动'), L('calibrated cameras → keypoints → triangulation → augmentation → IK', '标定相机 → 关键点 → 三角化 → 增强 → 逆运动学'), L('q(t), residuals', 'q(t)、残差'), L('provided IK reproduced; raw video not rerun', '提供的逆运动学已复现；原始视频未重算')],
      [L('EMG', '肌电'), L('band-pass 20–450 Hz, data-driven notch, envelope, normalization, activation dynamics', '20–450 Hz 带通、数据驱动陷波、包络、归一化、激活动力学'), L('e(t), a(t)'), L('implemented (trial-peak normalization)', '已实现（试次峰值归一化）')],
      [L('Spatial registration', '空间配准'), L('bone-wise similarity ICP → TPS; markers ↔ MRI landmarks', '逐骨相似变换 ICP → 薄板样条；标记点 ↔ MRI 标志点'), L('T_body→MRI'), L('bones implemented; markers need same subject', '骨骼已实现；标记点需同一受试者')],
      [L('Temporal synchronization', '时间同步'), L('hardware trigger; residual offset by cross-correlation; EMD estimated separately', '硬件触发；以互相关估计残余偏移；机电延迟单独估计'), L('common timeline', '统一时间轴'), L('UCI: one device clock; cross-device planned', 'UCI：单设备时钟；跨设备计划中')],
      [L('Neuromuscular integration', '神经肌肉整合'), L('EMG-informed Hill model calibrated to dynamometer torque; a(t) drives FEM active stress (no double counting)', '以测力计力矩标定的肌电驱动 Hill 模型；a(t) 驱动有限元主动应力（不重复计算）'), L('muscle force, a(t) for FEM', '肌肉力、供有限元的 a(t)'), L('a(t) → FEM implemented; force planned', 'a(t) → 有限元已实现；力计划中')]] } },
    { table: { head: [L('Missing observation', '缺失的观测'), L('Fallback (labelled in every output)', '替代方案（在所有输出中标注）')], rows: [
      [L('raw video / calibration', '原始视频 / 标定'), L('provided processed kinematics; IK reproduction as check', '提供的处理后运动学；以逆运动学复现作检查')],
      [L('same-subject motion or EMG', '同一受试者的运动或肌电'), L('joint-angle transfer from another person (cross-subject transfer)', '从他人迁移关节角（跨受试者迁移）')],
      [L('MVC'), L('relative normalization; no force claims', '相对归一化；不作力的结论')],
      [L('EMG channel of the modelled muscle', '建模肌肉的肌电通道'), L('synergist proxy (VM for VL), explicitly marked', '协同肌代理（以 VM 代 VL），明确标注')],
      [L('tendon labels', '肌腱标注'), L('expert reference annotation in hybrid display, never reported as automatic', '混合显示中使用专家参考标注，绝不作为自动结果报告')]] } }] },

  // ------------------------------------------------------------------ D3
  { id: 'd3', num: 'D3', title: L('Reconstruction and deformation equations', '重建与形变公式'), blocks: [
    { h: L('Segmentation and surfaces', '分割与表面') },
    { eq: 'Dice = 2|P∩R| / (|P|+|R|)      HD95 = max(P95 d(∂P→∂R), P95 d(∂R→∂P))  [mm]      SD_τ = (|{x∈∂P: d(x,∂R)<τ}| + |{y∈∂R: d(y,∂P)<τ}|) / (|∂P|+|∂R|)' },
    { h: L('Functional anatomy', '功能解剖') },
    { eq: 'min_{s,R,t} Σ_i ‖ s R g_i + t − m_π(i) ‖²   (trimmed symmetric ICP)        f(x) = A x + b + Σ_k w_k ‖x − c_k‖   (3-D TPS)' },
    { p: L('Bones never deform during motion: TPS moves only attachment points and wrap centres; the hip centre comes from a sphere fit to the femoral head.', '运动中骨骼从不形变：薄板样条只移动附着点与包裹面中心；髋关节中心来自股骨头的球面拟合。') },
    { h: L('Activation', '激活') },
    { eq: 'e(t) = LP_6Hz(|notch(BP_20–450(x))|) / e_norm        da/dt = (e − a) / τ,   τ = τ_act if e > a, else τ_deact' },
    { h: L('Geometric deformation (Model A)', '几何形变（模型 A）') },
    { eq: 'v′ = (1−w(u)) v + w(u) A(t) v,   v″ = v′ + α g(u) r⊥(v′),   α s.t. Vol(v″) = Vol₀,   g(u) = 4u(1−u)', note: L('u: Laplace field between attachments; A(t): line-of-action-driven distal motion. Model A is geometric: it never represents activation.', 'u：附着之间的拉普拉斯场；A(t)：由作用线驱动的远端运动。模型 A 是几何模型：从不表达激活。') },
    { h: L('Physics-based deformation (Model B)', '基于物理的形变（模型 B）') },
    { eq: 'Ψ = c₁₀(Ī₁ − 3) + κ/2 (J − 1)² + Ψ_passive,f(λ̄_f) + a(t) σ_max f_L(λ̄_f) …      f = F f₀ / ‖F f₀‖,   λ_f = ‖F f₀‖,   J = det F' },
    { eq: 'ρ ü = ∇·P(F, a(t)) − d(u̇)   with   u = 0 on Γ_prox (femur frame),   x_dist tied to plate,   plate ⟷ T_ins(q(t)) by springs,   contact gap g_N ≥ 0' },
    { p: L('The current fibre direction f is derived from the deformation gradient; the Laplace field f₀ is a prior. Trajectory-driven runs prescribe q(t) through the insertion target and a(t) through the active term, and store the actual solver timestamps.',
      '当前纤维方向 f 由形变梯度导出；拉普拉斯场 f₀ 是先验。轨迹驱动计算通过止点目标给定 q(t)、通过主动项给定 a(t)，并保存实际求解器时间戳。') },
    { h: L('Online state lookup', '在线状态查表') },
    { eq: 'V(q, a) = Σ_i w_i(q, a) V_i,   only if (q, a) ∈ hull(solved states of ONE model variant) and the withheld-state error ≤ tolerance' },
    { p: L('Unconverged states, contact/material variants and loading vs unloading branches are never mixed in one interpolation; outside the covered domain the controls are limited or the exact solved clip is shown.', '不收敛状态、不同接触/材料变体以及加载与卸载分支绝不在同一插值中混用；在覆盖域外限制控件，或显示精确求解的片段。') }] },

  // ------------------------------------------------------------------ D4
  { id: 'd4', num: 'D4', title: L('Model selection and alternatives', '模型选择与备选方案'), blocks: [
    { compare: { title: L('Segmentation: general-purpose vs muscle-specific model', '分割：通用模型 vs 肌肉专用模型'), a: L('General anatomy segmenter', '通用解剖分割器'), b: L('Muscle-specific pretrained model (chosen)', '肌肉专用预训练模型（采用）'),
      rows: ROWS_C([['Output', '输出', 'organs / muscle groups', '器官 / 肌群', 'individual thigh and leg muscles + bones', '大腿与小腿单块肌肉 + 骨骼'], ['Data needed', '所需数据', 'none (pretrained)', '无（预训练）', 'none (pretrained)', '无（预训练）'],
        ['Limitation', '局限', 'quadriceps heads merged', '股四头肌各头合并', 'no tendons; merged small muscles', '无肌腱；小肌肉合并']]),
      choice: L('Individual quadriceps heads are required for a VL model.', 'VL 模型需要区分股四头肌各头。'), experiment: L('Per-structure Dice/HD95 of both on the same MRI against expert labels.', '在同一 MRI 上与专家标注对比两者的逐结构 Dice/HD95。') } },
    { compare: { title: L('Personalization: per-segment scaling vs non-rigid', '个体化：分段缩放 vs 非刚性'), a: L('Similarity / affine per bone', '每块骨相似 / 仿射变换'), b: L('Similarity + TPS (chosen)', '相似变换 + 薄板样条（采用）'),
      rows: ROWS_C([['Mechanism', '机制', 'one transform per bone', '每块骨一个变换', 'smooth warp from surface correspondences', '由表面对应得到的平滑形变'], ['Surface residual', '表面残差', 'larger (similarity only, [E08](../logs/#E08))', '较大（仅相似变换，[E08](../logs/#E08)）', '{f:tps_min:1}–{f:tps_max:1} mm', '{f:tps_min:1}–{f:tps_max:1} mm'],
        ['Risk', '风险', 'misses local shape', '忽略局部形状', 'extrapolation away from bone', '远离骨表面处外推']]),
      choice: L('TPS lowers surface error at negligible cost; joint centres are still checked independently.', '薄板样条以可忽略的成本降低表面误差；关节中心仍单独检查。'), experiment: L('Moment arms from both vs ultrasound/MRI-derived moment arms.', '两者的力臂与超声/MRI 推导的力臂对比。') } },
    { compare: { title: L('Motion: direct 3-D keypoints vs constrained IK', '运动：直接三维关键点 vs 约束逆运动学'), a: L('3-D keypoints as pose', '以三维关键点作为姿态'), b: L('Marker augmentation + IK with joint limits (chosen)', '标记点增强 + 含关节限位的逆运动学（采用）'),
      rows: ROWS_C([['Output', '输出', 'joint positions', '关节位置', 'joint angles consistent with the skeleton', '与骨骼一致的关节角'], ['Constraint', '约束', 'none (bone lengths vary)', '无（骨长变化）', 'fixed bone geometry, joint ranges', '固定骨几何、关节范围']]),
      choice: L('Deformation needs rigid bones and joint angles.', '形变需要刚性骨骼与关节角。'), experiment: L('Knee/hip angle RMSE of both vs marker mocap of the same trials.', '两者与同试次标记点动作捕捉对比膝/髋角均方根误差。') } },
    { compare: { title: L('Muscle force: optimization vs EMG-informed', '肌肉力：优化 vs 肌电驱动'), a: L('Static optimization', '静态优化'), b: L('EMG-informed, calibrated (proposed)', '肌电驱动并标定（拟采用）'),
      rows: ROWS_C([['Input', '输入', 'kinematics + external loads', '运动学 + 外力', 'kinematics + EMG + torque', '运动学 + 肌电 + 力矩'], ['Weakness', '缺点', 'misses co-contraction', '无法表达共收缩', 'needs MVC + calibration trials', '需要 MVC 与标定试次']]),
      choice: L('Deformation under co-contraction is a core question.', '共收缩下的形变是核心问题。'), experiment: L('Held-out isometric torques from both vs dynamometer.', '两者在留出等长力矩上与测力计对比。') } },
    { compare: { title: L('Deformation: geometric vs FEM vs reduced / learned', '形变：几何 vs 有限元 vs 降阶 / 学习'), a: L('Geometric Model A (implemented)', '几何模型 A（已实现）'), b: L('FEM Model B (implemented) → lookup / reduced (proposed)', '有限元模型 B（已实现）→ 查表 / 降阶（拟建）'),
      rows: ROWS_C([['Captures', '可表达', 'attachments, volume', '附着、体积', 'active stress, incompressibility, contact', '主动应力、不可压缩、接触'], ['Cost', '成本', 'ms / frame', '毫秒/帧', 'offline per state → ms playback', '离线逐状态 → 毫秒级回放']]),
      choice: L('Model A as a labelled real-time fallback; Model B for mechanics; reduced or learned models only after independent validation of B.', '模型 A 作为标注清楚的实时回退；模型 B 用于力学；仅在 B 经独立验证后再用降阶或学习模型。'), experiment: L('Thickness error of A, B and the reduced model vs ultrasound and multi-pose MRI.', 'A、B 与降阶模型的厚度误差与超声和多体位 MRI 对比。') } }] },

  // ------------------------------------------------------------------ D5
  { id: 'd5', num: 'D5', title: L('Datasets, training and experimental design', '数据集、训练与实验设计'), blocks: [
    { table: { head: [L('Dataset', '数据集'), L('Content', '内容'), L('Access', '获取'), L('Role', '用途')], rows: [
      [L('UM lower-limb MRI (doi:10.22452/RD/5T6TZ7)', 'UM 下肢 MRI（doi:10.22452/RD/5T6TZ7）'), L('1 subject, 6 contrasts, 67 labelled structures', '1 名受试者，6 种对比度，67 个标注结构'), L('public, CC0', '公开，CC0'), L('anatomy, benchmark (in use)', '解剖、基准（使用中）')],
      [L('OpenCap public example', 'OpenCap 公开示例'), L('processed markers + IK; videos without usable calibration', '处理后的标记点 + 逆运动学；视频缺可用标定'), L('public', '公开'), L('squat motion (in use, cross-subject)', '深蹲运动（使用中，跨受试者）')],
      [L('UCI EMG Lower Limb (doi:10.24432/C5ZW3P)', 'UCI 下肢肌电（doi:10.24432/C5ZW3P）'), L('22 subjects, 4 sEMG + goniometer, one device clock', '22 名受试者，4 路表面肌电 + 测角仪，单设备时钟'), L('public, CC BY 4.0', '公开，CC BY 4.0'), L('seated extension (in use, cross-subject)', '坐姿伸膝（使用中，跨受试者）')],
      [L('OpenCap validation data', 'OpenCap 验证数据'), L('video + mocap + EMG + force plates', '视频 + 动作捕捉 + 肌电 + 测力台'), L('registration required', '需注册'), L('video-IK and EMG-force validation (no MRI)', '视频逆运动学与肌电-力验证（无 MRI）')],
      [L('Planned pilot (N = 5)', '计划试点（N = 5）'), L('same-session MRI, video, mocap, sEMG + MVC, ultrasound, dynamometer', '同次采集 MRI、视频、动作捕捉、表面肌电 + MVC、超声、测力计'), L('ethics approval needed', '需伦理审批'), L('subject-specific validation', '受试者特异验证')]] } },
    { list: [
      L('Data construction: tendon/aponeurosis labels and insertion areas (ultrasound-guided), landmark sets, EMG channel maps — model-assisted with expert review; independent second-rater sets reserved for evaluation.', '数据构建：肌腱/腱膜标注与止点区域（超声引导）、标志点集、肌电通道映射——模型辅助并经专家审核；独立的第二评分者数据集保留用于评估。'),
      L('Training-free baseline (now): pretrained segmentation and pose models, prior materials, FEM states; no network is trained.', '无训练基线（当前）：预训练分割与姿态模型、先验材料、有限元状态；不训练任何网络。'),
      L('Splits: strictly subject-level; calibration trials vs held-out trials within a subject; no frame or trial mixing across splits.', '划分：严格按受试者；受试者内标定试次 vs 留出试次；不同划分之间不混用帧或试次。'),
      L('Future training (only if justified): a surrogate on FEM states sampled adaptively along observed (q, a) trajectories; inputs (q, a, shape code), targets nodal displacements on a shared topology; validated on withheld FEM states (verification) and same-subject ultrasound (validation).', '未来训练（仅在必要时）：在沿观测 (q, a) 轨迹自适应采样的有限元状态上训练代理；输入 (q, a, 形状编码)，目标为共享拓扑上的节点位移；在留出的有限元状态（数值验证）与同一受试者超声（验证）上检验。')] },
    { table: { head: [L('Experiment', '实验'), L('Compared', '对比'), L('Purpose', '目的')], rows: [
      [L('Baselines', '基线'), L('rigid; geometric Model A; scaled generic model', '刚体；几何模型 A；缩放通用模型'), L('value of personalization and mechanics', '个体化与力学的价值')],
      [L('Controls', '对照'), L('activation off vs on along the same trajectory; two postures at matched activation', '同一轨迹上激活关 vs 开；相同激活下两个姿态'), L('separate the activation effect from the pose effect', '区分激活效应与姿态效应')],
      [L('Ablations', '消融'), L('TPS on/off; attachment patch variants; contact on/off; material priors; mesh and time-step', '薄板样条开/关；附着区域变体；接触开/关；材料先验；网格与时间步'), L('attribute errors to components', '将误差归因到各组件')],
      [L('Independent validation', '独立验证'), L('ultrasound thickness/pennation, dynamometer torque, multi-pose MRI', '超声厚度/羽状角、测力计力矩、多体位 MRI'), L('in-vivo claims', '在体结论')]] } }] },

  // ------------------------------------------------------------------ D6
  { id: 'd6', num: 'D6', title: L('Metrics, technical risks and solutions', '指标、技术风险与解决方案'), blocks: [
    { p: L('Acceptance values are PROPOSED targets; achieved values are recorded in the [Exp Logs](../logs/).', '验收值为拟定目标；实际结果记录在[实验日志](../logs/)中。') },
    { table: { head: [L('Challenge', '挑战'), L('Root cause', '根本原因'), L('Mitigation', '缓解措施'), L('Needs', '所需条件'), L('Evaluation → acceptance', '评估 → 验收')], rows: [
      [L('Tendon / aponeurosis geometry', '肌腱 / 腱膜几何'), L('not predicted by pretrained models', '预训练模型不预测'), L('semi-automatic labels + region model', '半自动标注 + 区域模型'), L('expert time', '专家时间'), L('surface Dice vs 2nd rater → within inter-rater band', '与第二评分者的表面 Dice → 在评分者间范围内')],
      [L('Cross-subject data', '跨受试者数据'), L('no public same-subject multimodal set', '无公开同一受试者多模态数据'), L('pilot acquisition on one trigger', '共享触发的试点采集'), L('ethics, MRI + lab', '伦理、MRI + 实验室'), L('clock offset → < 2 ms', '时钟偏移 → < 2 ms')],
      [L('FEM robustness at high activation', '高激活时的有限元鲁棒性'), L('weakly anchored isolated muscle', '弱锚定的孤立肌肉'), L('aponeurosis attachments, neighbour contact, load ramp', '腱膜附着、相邻接触、加载斜坡'), L('multi-muscle labels', '多肌肉标注'), L('converged over the observed (q, a) domain; no inverted elements', '在观测 (q, a) 域内收敛；无反转单元')],
      [L('Material parameters', '材料参数'), L('no mechanical data', '无力学数据'), L('inverse FEM on ultrasound + torque', '基于超声 + 力矩的逆有限元'), L('ultrasound, dynamometer', '超声、测力计'), L('thickness error → ≤ test–retest repeatability', '厚度误差 → ≤ 重测重复性')],
      [L('Knee kinematics', '膝关节运动学'), L('1-DOF generic joint (tibia MRI-pose residual {f:tib_resid_mm:1} mm / {f:tib_resid_deg:1}°)', '单自由度通用关节（胫骨 MRI 体位残差 {f:tib_resid_mm:1} mm / {f:tib_resid_deg:1}°）'), L('multi-pose MRI kinematics', '多体位 MRI 运动学'), L('2–3 MRI poses', '2–3 个 MRI 体位'), L('MRI-pose residual → < 3 mm / 3°', 'MRI 体位残差 → < 3 mm / 3°')],
      [L('Browser display of mechanics', '浏览器中的力学显示'), L('FEM cost; coverage of (q, a)', '有限元成本；(q, a) 覆盖'), L('exact solved clips; validated lookup in the covered domain', '精确求解片段；覆盖域内经验证的查表'), L('state set', '状态集'), L('withheld-state error < 2 mm; ≥ 30 fps on a laptop', '留出状态误差 < 2 mm；笔记本 ≥ 30 fps')]] } }] },

  // ------------------------------------------------------------------ D7
  { id: 'd7', num: 'D7', title: L('12-week PoC plan and resources', '12 周 PoC 计划与资源'), blocks: [
    { h: L('Plan', '计划'), id: 'plan' },
    { svg: 'gantt' },
    { dyn: 'plan' },
    { p: L('The plan starts from the implemented prototype and does not reschedule it. Ethics approval and MRI/lab access may not be obtainable within 12 weeks; P4–P5 then use public multimodal data and remain explicitly cross-subject.', '本计划以已实现的原型为起点，不重复排期。伦理审批与 MRI/实验室使用可能无法在 12 周内完成；届时 P4–P5 改用公开多模态数据，并明确保持跨受试者。') },
    { h: L('Resources and budget', '资源与预算'), id: 'budget' },
    { dyn: 'budget' }] },

  // ------------------------------------------------------------------ references
  { id: 'refs', num: 'R', title: L('References', '参考文献'), blocks: [
    { list: [L('McKay et al., J Imaging 2024 — doi:10.3390/jimaging10110262 (MuscleMap)', 'McKay et al., J Imaging 2024 — doi:10.3390/jimaging10110262（MuscleMap）'),
      L('Delp et al., IEEE TBME 2007 — doi:10.1109/TBME.2007.901024; Seth et al., PLoS Comput Biol 2018 — doi:10.1371/journal.pcbi.1006223 (OpenSim)', 'Delp et al., IEEE TBME 2007 — doi:10.1109/TBME.2007.901024；Seth et al., PLoS Comput Biol 2018 — doi:10.1371/journal.pcbi.1006223（OpenSim）'),
      L('Rajagopal et al., IEEE TBME 2016 — doi:10.1109/TBME.2016.2586891'),
      L('Uhlrich et al., PLoS Comput Biol 2023 — doi:10.1371/journal.pcbi.1011462 (OpenCap)', 'Uhlrich et al., PLoS Comput Biol 2023 — doi:10.1371/journal.pcbi.1011462（OpenCap）'),
      L('Blemker et al., J Biomech 2005 — doi:10.1016/j.jbiomech.2004.04.009; Choi & Blemker, PLoS One 2013 — doi:10.1371/journal.pone.0077576', 'Blemker et al., J Biomech 2005 — doi:10.1016/j.jbiomech.2004.04.009；Choi & Blemker, PLoS One 2013 — doi:10.1371/journal.pone.0077576'),
      L('Lloyd et al. 2012 (ArtiSynth) — doi:10.1007/8415_2012_126; Geuzaine & Remacle 2009 (Gmsh) — doi:10.1002/nme.2579', 'Lloyd et al. 2012（ArtiSynth）— doi:10.1007/8415_2012_126；Geuzaine & Remacle 2009（Gmsh）— doi:10.1002/nme.2579'),
      L('Thelen, J Biomech Eng 2003 — doi:10.1115/1.1531112; Pizzolato et al., J Biomech 2015 (CEINMS) — doi:10.1016/j.jbiomech.2015.09.021', 'Thelen, J Biomech Eng 2003 — doi:10.1115/1.1531112；Pizzolato et al., J Biomech 2015（CEINMS）— doi:10.1016/j.jbiomech.2015.09.021'),
      L('Bookstein, IEEE TPAMI 1989 — doi:10.1109/34.24792; Besl & McKay 1992 — doi:10.1109/34.121791; Umeyama 1991 — doi:10.1109/34.88573', 'Bookstein, IEEE TPAMI 1989 — doi:10.1109/34.24792；Besl & McKay 1992 — doi:10.1109/34.121791；Umeyama 1991 — doi:10.1109/34.88573'),
      L('Stansfield et al., PLoS Comput Biol 2026 — doi:10.1371/journal.pcbi.1014073'),
      L('Wang, Matcuk, Barbič, ACM TOG 2021 — doi:10.1145/3443703 (personalized anatomy from MRI)', 'Wang, Matcuk, Barbič, ACM TOG 2021 — doi:10.1145/3443703（基于 MRI 的个体化解剖）')] }] },
];
