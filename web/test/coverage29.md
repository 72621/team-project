# B · 三层覆盖接入

基于 origin/main 2997d3e，保留一键质检、clean.js 的断行处理和 AI 建议。只提交解析、矩阵、统计与测试文件。I 负责以下入口。

## 接线

1. Workspace.vue 步骤 2 的 Coverage 加 :docs="a.docs"。保留 entries、config、rules 和 reparse、preview。步骤 6 的只读 Coverage 加 :snapshot="run.phase3?.coverage"，保持 :entries="run.coverage"。历史不传工作稿，不用新数据反推旧版本。无快照仅沿用已有条件数。
2. 在 start() 执行 execute() 完成且通过空值检查后，a.runs.push(result) 之前，或由 I 在 run.js 完成 AI、规则和告警合并后统一设置一次。

```js
import { coverageSnapshot } from './phase3/coverageStats.js'

result.phase3 ??= {}
result.phase3.coverage = coverageSnapshot(a.docs, result.coverage, result.config)
```

3. Input.vue 给增强解析结果另赋 ID 的现有逻辑仍可用。replaceDocs 会同步增强解析行、忽略行和单元的 docId。建议收到增强响应后用 doc.id ??= crypto.randomUUID() 保留服务端已分配的 ID。粘贴文本或旧项目若没有 units，显示总量未知，不按 rows.length 推算。
4. C 监听 preview(row)。有正文的行保留原 file、kind、loc、page、chapter、text，增加 docId、revision、rowId、start、end、method、可选 boxes。无正文时传 unitId、文件、修订、页码、位置和空文本，须按版本和页码直接打开原件，不能按文本匹配，也不能伪造行。没有原件时展示失败原因和位置。C 需要以项目 ID 隔离不同项目，尤其是 A 的固定示例编号。B 没有修改原件存储。

## 统计口径

- files[].groups 按 page、paragraph、tableRow、sheetRow、image、line 分组。done 只计 ok。partial、failed、pending、blank 分列，无法确定总数用 null。gaps 含原因和可预览的行。warnings 保留原始警告。浏览器 Word 的嵌图随所属段落或表格行标记缺口，本机增强另计图片。整个损坏的文件、加密 PDF 仍沿用上传错误，不推算页数。
- original 按原文块去重。合并断行使用 originals 回溯，人工排除属于有依据的处理。每个块可能有多个标签，只要有一个部分待分类就不计入已处理。页眉和说明采用启发式分类。旧行无 ID 回退文件名、位置、原文组合。
- conditions 复用 review.js 的算法。complete 为 false 的失败、缺证、停用和冲突不计入已核验。special 仅在专项模式产生，按关联规则类别划定。文件、章节、必查、评分和状态筛选不改变统计。config.dispositionHistory 保存排除、恢复及补录，修改后随工作稿保存，执行时复制到 history。
- 坐标为旋转校正后的左上原点比例。PDF.js 文本盒携带行内 UTF-16 左闭右开区间。本机增强为行框、表行框或 OCR 框，仍保留原 bbox 和 ocrBox。缺少可靠框时使用片段。clean 合并行需逐个使用 originals 的范围。OCR 低于 75% 或仅识别到边缘文字、部分日期疑似截断时提示核对。规则无法覆盖全部识别错误。

## 回归

仓库根目录运行 npm.cmd --prefix web test、npm.cmd --prefix web run build 和 python -X utf8 -m unittest backend.test_phase2 backend.test_coverage29。backend 使用包相对导入，当前 Python 3.13 的默认 discover -s backend 会在导入阶段报错，按模块运行两个测试文件。

运行 npm.cmd --prefix web run dev -- --host 127.0.0.1 后访问 /test/CoveragePreview.html。默认使用最小文本样例。传给 CoveragePreview 的 samples 可替换为 A 的 docs 或 backend.documents.parse 实际返回的文档数组。验证筛选、排除及撤销、返回配置、核验后只读，检查文件缺口始终可见。该验证页不进入生产入口。
