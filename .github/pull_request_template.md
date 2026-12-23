<!--
标题用英文 / Title in English: `type(scope): what the owner sees`
type: feat | fix | docs | refactor | test | chore | build | ci | perf
fix 写现象和触发条件，不写实现 / For a fix, name the symptom and its trigger, not the code change:
  好 / Good: fix(pet): the pet jumps back after a drag at 150 % scaling
  不好 / Bad:  fix(pet): use getCursorScreenPoint in drag handler
中文用户的正文请用中文写，不要发英文，用 AI 代写的也一样；只有标题用英文。不适用的小节写「无 / None」，不要删。
If you speak Chinese, write the body in Chinese; otherwise in English. Write "无 / None" in a section that does not apply; do not delete it.
-->

## 关联 / Related

<!--
新增功能（feat）：必须先提 Feature Issue，等维护者或项目协作者在 Issue 中明确同意后，才能开始开发或提交 PR。
请在此用 Closes #N 或 Refs #N 关联已获批的 Issue。未经事先同意的功能 PR 可能会被直接关闭。
非新增功能（如 fix、docs）：无需事先获批。有相关 Issue 请关联，没有则写「无」。

New features (feat): Open a Feature Issue first. Wait for a maintainer or project collaborator to explicitly
approve it in the issue before you start development or open a PR. Link the approved issue here with
Closes #N or Refs #N. We may close a feature PR if development began before approval.
Other changes (e.g. fix, docs): No prior approval needed. Link a related issue or write "None".
-->

## 为什么 / Why

<!-- 解决什么问题，改完后用户看到什么。一两句。/ The problem and what the owner sees after the change. One or two sentences. -->

## 改了什么 / What changed

<!-- 3–6 条，按行为写，不罗列文件。/ 3–6 bullets about behavior, not a file list. -->

-

## 改动类型和证据 / Change type and evidence

<!--
这个 PR 涉及哪几类就勾哪几类，可以多选，并附上对应的证据。截图、录屏和日志先遮盖隐私和密钥。
缺证据就写明「没做」和原因，合并前要补上。
Tick every type this PR touches and attach its evidence. Hide private data and keys in screenshots, recordings and logs.
If evidence is missing, write "not done" and why; it must be added before the merge.
-->

- [ ] 前端界面 / Frontend look（布局、样式、文案 / layout, style, text）：附改前、改后的截图 / before and after screenshots
- [ ] 动作 / Motion（动画、拖动、切换、交互过程 / animation, drag, transition, interaction flow）：附录屏 / a screen recording
- [ ] AI 后端 / AI backend（提示词、模型调用、主管、上下文、工具、Agent 接入 / prompts, model calls, Herder, context, tools, agent connection）：用真实的 key 跑过，结果写进「验证」，mock 不算 / run with a real key and reported under Verification; a mock does not count
- [ ] 其他后端 / Other backend（存储、渠道、同步等 / storage, channels, sync and so on）：测试写进「验证」 / tests under Verification
- [ ] 只有文档、测试、CI 或构建 / Only docs, tests, CI or build

## 文档同步 / Docs in sync

<!-- 按 AGENTS.md「Docs stay in sync with code」勾选；不适用的勾「不需要」并写原因。/ Per AGENTS.md; tick "not needed" with a reason when one does not apply. -->

- [ ] spec 页 / Spec page:
- [ ] ADR（含索引 / with the index）:
- [ ] E2E 场景（`docs/spec/07-delivery.md`）和测试 / E2E scenario and its test:
- [ ] `README.md` 与 `README.zh-CN.md` 一起改 / changed together
- [ ] 不需要，原因 / Not needed, because:

## 风险 / Risk

<!-- 动到下列任何一项就勾上，并说明为什么仍然安全。/ Tick any you touched and say why it stays safe. -->

- [ ] 守卫列表、规则、审批或「出错交给人」/ Guard list, rules, approvals or fail-toward-the-human
- [ ] `packages/protocol` 合约 / contract
- [ ] 密钥、日志、herd.db 内容 / Secrets, logs, herd.db content
- [ ] Agent 配置导出 / Agent config export
- [ ] 以上都没有 / None of these

## 验证 / Verification

<!--
只写实际运行过的命令或操作。跳过、失败、没运行都如实写，不能写成通过。
List only what you actually ran. Write skipped, failed or not run as such; never as passed.
-->

| 检查 / Check | 结果 / Result | 环境 / Environment |
| --- | --- | --- |
| `pnpm check` | | |
| `pnpm test`（或指定的测试文件 / or named test files） | | |
| 真实飞书 / Real Feishu | | |
| 桌面 App 手动 / Desktop app by hand | | |
| 真实 key / Real key（服务和模型、试了什么、看到什么；不要贴 key / service and model, what you tried, what you saw; never paste the key） | | |

## AI 参与 / AI use

<!-- 用了哪个 Agent 和模型，哪些部分由人看过。/ Which agent and model, and which parts a human reviewed. -->
