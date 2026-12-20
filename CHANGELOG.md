# Changelog

Generated from PR titles at release by release-please. Versions follow
[semver](https://semver.org); before 1.0, minor versions may change behavior.

## [0.8.0](https://github.com/JCIOriente/baton/compare/v0.7.0...v0.8.0) (2026-12-20)


### ⚠ BREAKING CHANGES

* **config:** refuse an advisory step on a never-advisory gate ([#261](https://github.com/JCIOriente/baton/issues/261))

### Features

* **cli:** baton init and doctor suggest a step for every applicable gate ([#272](https://github.com/JCIOriente/baton/issues/272)) ([2f7811e](https://github.com/JCIOriente/baton/commit/2f7811e5d9e77fd32f06e257cc0b812c2cad1338))
* **cli:** coverage and suggestions per deployable ([#323](https://github.com/JCIOriente/baton/issues/323)) ([9791e3b](https://github.com/JCIOriente/baton/commit/9791e3b4d8fe386ecdf5fe0f70a94872a63b2525))
* **cli:** dependsOn direction check in baton structure ([#322](https://github.com/JCIOriente/baton/issues/322)) ([83fa499](https://github.com/JCIOriente/baton/commit/83fa499fccd168e2b38189f831de8c1cdee7c460))
* **cli:** doctor reports gate gaps, and context and init show gates ([#181](https://github.com/JCIOriente/baton/issues/181)) ([5f9bcda](https://github.com/JCIOriente/baton/commit/5f9bcdab3f3b6c68ab17704d9ddb9ace991820c4))
* **cli:** gate applicability by kind ([#296](https://github.com/JCIOriente/baton/issues/296)) ([4b9b506](https://github.com/JCIOriente/baton/commit/4b9b506c634807c35f22690b470beb7b43b1f7e0))
* **cli:** gate applicability per deployable ([#321](https://github.com/JCIOriente/baton/issues/321)) ([50051c0](https://github.com/JCIOriente/baton/commit/50051c024e132b0952b234f676bba0b7a56196c5))
* **cli:** gate catalog, applicability and config validation ([#177](https://github.com/JCIOriente/baton/issues/177)) ([fa1a0f9](https://github.com/JCIOriente/baton/commit/fa1a0f9a7066aefbcc7aa0773d021e05f9959b57))
* **cli:** kinds in the session context, baton init and doctor ([#298](https://github.com/JCIOriente/baton/issues/298)) ([80d914b](https://github.com/JCIOriente/baton/commit/80d914b3a82a9d0fd012599562ab4db09ab81b5d))
* **cli:** kinds module and deployables validation ([#290](https://github.com/JCIOriente/baton/issues/290)) ([a1d0fc2](https://github.com/JCIOriente/baton/commit/a1d0fc2f50f595112424a4a38ab83ee43f12b504))
* **cli:** monorepo session context, doctor findings and the verify slice flags ([#324](https://github.com/JCIOriente/baton/issues/324)) ([65b2be2](https://github.com/JCIOriente/baton/commit/65b2be2990315b0244083c1d5462f763ec088fbc))
* **cli:** publish the CLI to npm as @jcioriente/baton ([#176](https://github.com/JCIOriente/baton/issues/176)) ([16dc696](https://github.com/JCIOriente/baton/commit/16dc696f45278a4019534c6f59ce757f85e00b2b))
* **cli:** run validate by stage, with advisory steps and gate lines in the PR body ([#180](https://github.com/JCIOriente/baton/issues/180)) ([9df3714](https://github.com/JCIOriente/baton/commit/9df3714c4bba7d3949ff5cac448409107f633fac))
* **cli:** several deployables in the config, with ownership and validation ([#318](https://github.com/JCIOriente/baton/issues/318)) ([6c365fe](https://github.com/JCIOriente/baton/commit/6c365fe0ac040f0f7070e837440aa6e3cce08460))
* **cli:** suggestion module for every applicable gate ([#270](https://github.com/JCIOriente/baton/issues/270)) ([97880a9](https://github.com/JCIOriente/baton/commit/97880a90a062aa2c7fba1a089bbc4204b5687ff5))
* **cli:** suggestions for the kind gates ([#297](https://github.com/JCIOriente/baton/issues/297)) ([8bb8d7a](https://github.com/JCIOriente/baton/commit/8bb8d7aed327625a57d0ea84e0d59427c397419d))
* **cli:** verify slices by deployable and repo, and the time trigger ([#319](https://github.com/JCIOriente/baton/issues/319)) ([fd463fb](https://github.com/JCIOriente/baton/commit/fd463fbcdb35f84003eae45432c1442782ce3334))
* **config:** baton records its own cli preset, tools and ci ([#247](https://github.com/JCIOriente/baton/issues/247)) ([a47702b](https://github.com/JCIOriente/baton/commit/a47702bb491a4d2c118150918ace93daf0d9d068))
* **config:** record presets, tools and ci, and print them in the session context ([#241](https://github.com/JCIOriente/baton/issues/241)) ([c6f30ff](https://github.com/JCIOriente/baton/commit/c6f30ff2ea204a30c13b5a5721576b8e66f41767))
* **config:** refuse an advisory step on a never-advisory gate ([#261](https://github.com/JCIOriente/baton/issues/261)) ([5bf7d07](https://github.com/JCIOriente/baton/commit/5bf7d07ade940ca9ce46fa5516d593dba9a3f317))
* **gates:** apply the structure gate to every repo, and run it on baton ([#221](https://github.com/JCIOriente/baton/issues/221)) ([3b0cfa6](https://github.com/JCIOriente/baton/commit/3b0cfa63c390083db6aa72ca800033604249186e))
* **guard:** refuse commits and edits in worktrees outside .worktrees/ ([#216](https://github.com/JCIOriente/baton/issues/216)) ([3f1cc26](https://github.com/JCIOriente/baton/commit/3f1cc2699c61498bfe15408f82414ec3260f1c80))
* **hooks:** refuse git commit --no-verify in baton repos ([#174](https://github.com/JCIOriente/baton/issues/174)) ([92ea591](https://github.com/JCIOriente/baton/commit/92ea5916af33ef22ad99b589221e33c0deb70e60))
* **hooks:** run commit-stage gates from the pre-commit hook ([#178](https://github.com/JCIOriente/baton/issues/178)) ([ea90604](https://github.com/JCIOriente/baton/commit/ea90604cc25d45f43c72fbeb2db0c15717b54818))
* **kinds:** the six kind profiles ([#292](https://github.com/JCIOriente/baton/issues/292)) ([5900f63](https://github.com/JCIOriente/baton/commit/5900f63ebc4ea22c4282ba1d10f76f1f513c1648))
* **skills:** document the .worktrees/ folder in the skills, guides and architecture ([#213](https://github.com/JCIOriente/baton/issues/213)) ([eea8360](https://github.com/JCIOriente/baton/commit/eea836048e0a056d3d6199c5f813b03c12b0fcf9))
* **skills:** init, plan, implement and review read the recorded choices ([#239](https://github.com/JCIOriente/baton/issues/239)) ([fa4757d](https://github.com/JCIOriente/baton/commit/fa4757de8b17be9a282bab97af1853d8096b5bbb))
* **skills:** kind in the decision brief, init and spec skills ([#295](https://github.com/JCIOriente/baton/issues/295)) ([01a95b8](https://github.com/JCIOriente/baton/commit/01a95b89319a2026c50aaf456cdca3502f94d4a1))
* **skills:** one step per check in init, coverage in plan, no weakened gates in verify ([#262](https://github.com/JCIOriente/baton/issues/262)) ([c352e65](https://github.com/JCIOriente/baton/commit/c352e65ff1cddbfe228c41e4ebd043aa745d3c89))
* **skills:** several deployables in the decision brief and the spec and init skills ([#316](https://github.com/JCIOriente/baton/issues/316)) ([a94f414](https://github.com/JCIOriente/baton/commit/a94f4142d2aec0465d015a12d7e6178ee205edc4))
* **skills:** split files in the same PR, never raise the allowlist, review structure ([#208](https://github.com/JCIOriente/baton/issues/208)) ([5241417](https://github.com/JCIOriente/baton/commit/5241417a5497d5409d68b0f2450c7c20cdf383a8))
* **skills:** test levels in the common guide, templates, skills and tests reviewer ([#294](https://github.com/JCIOriente/baton/issues/294)) ([e858340](https://github.com/JCIOriente/baton/commit/e8583406b9e2281f9ae3bdf8540f10290fe7a22a))
* **spec:** gate policy items in the decision brief, and an adoption flow for existing repos ([#269](https://github.com/JCIOriente/baton/issues/269)) ([d938636](https://github.com/JCIOriente/baton/commit/d938636d4c683657fb6c22c70cbeaa2b58b088dc))
* **spec:** run the decision brief first for an unrecorded or new preset stack ([#243](https://github.com/JCIOriente/baton/issues/243)) ([632f8f7](https://github.com/JCIOriente/baton/commit/632f8f7faf59b43d36d5fbb8e2d04d9e6b60563b))
* **stacks:** audit policy, coverage rule, e2e smoke set, and yarn berry only ([#268](https://github.com/JCIOriente/baton/issues/268)) ([b6b72f2](https://github.com/JCIOriente/baton/commit/b6b72f2546760cf56bad4816230b34b1e98f141d))
* **stacks:** kind gates in the Suggested steps and the user docs ([#293](https://github.com/JCIOriente/baton/issues/293)) ([b389bb1](https://github.com/JCIOriente/baton/commit/b389bb135a0f350088248a4e97d3f83ca51cb58b))
* **stacks:** monorepo rules in the guides, the CI matrix and the configuration docs ([#314](https://github.com/JCIOriente/baton/issues/314)) ([d90213a](https://github.com/JCIOriente/baton/commit/d90213ada96a57a12123b2b96e2012156983dbe9))
* **stacks:** rust-service and node-service presets and the Rust gate tools ([#240](https://github.com/JCIOriente/baton/issues/240)) ([247249a](https://github.com/JCIOriente/baton/commit/247249ae372148c941415b12da5cd8dbd739c83c))
* **stacks:** size and structure rules and a Layout section per stack guide ([#209](https://github.com/JCIOriente/baton/issues/209)) ([84a0423](https://github.com/JCIOriente/baton/commit/84a04231e21be4f9aae10fdfa3137e9f5dbb4f78))
* **stacks:** suggested steps and coverage in the TypeScript and Rust Gate tools tables ([#273](https://github.com/JCIOriente/baton/issues/273)) ([b970267](https://github.com/JCIOriente/baton/commit/b970267b688c115d6cd481193499749a9fdcddf5))
* **stacks:** web-frontend preset and the TypeScript gate tools ([#242](https://github.com/JCIOriente/baton/issues/242)) ([357db2b](https://github.com/JCIOriente/baton/commit/357db2b5a58686cccd002f8bb75a0f7138171143))
* **structure:** add the baton structure command and its config ([#220](https://github.com/JCIOriente/baton/issues/220)) ([a3f35cc](https://github.com/JCIOriente/baton/commit/a3f35ccfdb0895cfc0fc0532cc155f9d2403dc32))
* **structure:** line counting, glob matching and allowlist classification ([#211](https://github.com/JCIOriente/baton/issues/211)) ([0d95203](https://github.com/JCIOriente/baton/commit/0d9520308c998e3d9eafe95991822ca2a4afbb51))
* **worktree:** clean, status and doctor report worktrees outside .worktrees/ ([#218](https://github.com/JCIOriente/baton/issues/218)) ([1c9d5bf](https://github.com/JCIOriente/baton/commit/1c9d5bfe8f262841c77343233f3ad74939b5f9f5))
* **worktree:** create every worktree in .worktrees/ ([#215](https://github.com/JCIOriente/baton/issues/215)) ([19704e8](https://github.com/JCIOriente/baton/commit/19704e82fb7ebcf0529c2c963b482b3996e1c21f))


### Bug Fixes

* **cli:** keep invalid paths and unknown gates out of covered-and-skipped lines ([#329](https://github.com/JCIOriente/baton/issues/329)) ([8219166](https://github.com/JCIOriente/baton/commit/82191662aed18bf87657fe92df9be837265f68d5))
* **cli:** reach GitHub over REST, so baton's task commands work where GraphQL is refused (Claude Code cloud sessions) ([#348](https://github.com/JCIOriente/baton/issues/348)) ([1825c68](https://github.com/JCIOriente/baton/commit/1825c682ac891efb60c0c3fa0939289f06d6a4b2))
* **cli:** read the Cargo target dependency table form in the direction check ([#331](https://github.com/JCIOriente/baton/issues/331)) ([f87df6b](https://github.com/JCIOriente/baton/commit/f87df6b195a31f4e7c7b88f6773111caab2a7a2b))
* **config:** read .baton/config.json from the current worktree ([#212](https://github.com/JCIOriente/baton/issues/212)) ([a834a15](https://github.com/JCIOriente/baton/commit/a834a15c18ab20af546136f3c753c28030f312bc))
* **context:** tell a branch that predates the config to rebase or merge, not to run baton:init ([#355](https://github.com/JCIOriente/baton/issues/355)) ([593eb52](https://github.com/JCIOriente/baton/commit/593eb52021465e41c789169a56642de5832b0094))
* **deps:** baton:deps stops on yarn classic (v1) repos and says it isn't supported, matching init and doctor ([#357](https://github.com/JCIOriente/baton/issues/357)) ([8fdecf5](https://github.com/JCIOriente/baton/commit/8fdecf559ce3e528bff9d7af3a22f5348519aba8))
* **detect:** tell yarn berry from yarn classic, and suggest no v1 commands ([#267](https://github.com/JCIOriente/baton/issues/267)) ([fd910a6](https://github.com/JCIOriente/baton/commit/fd910a6bd25497739c37c043c109e404b914b89b))
* **release:** create the pack directory before npm pack in the release workflow ([#361](https://github.com/JCIOriente/baton/issues/361)) ([5c4021d](https://github.com/JCIOriente/baton/commit/5c4021d836033e6964c82a98efa5afb34e7e6d3d))
* **skills:** end the outside-directories brief run once every listed directory was asked ([#333](https://github.com/JCIOriente/baton/issues/333)) ([090b2d5](https://github.com/JCIOriente/baton/commit/090b2d5fe0b49aaa4f76da6f692c0c1026445c34))
* **skills:** integrate reports what worktree clean skips or fails to remove ([#339](https://github.com/JCIOriente/baton/issues/339)) ([2d62355](https://github.com/JCIOriente/baton/commit/2d62355b77554fe9f5174e844e16b915a4e15094))
* **skills:** skills call GitHub over REST (gh api), so they work where GraphQL is refused (Claude Code cloud sessions) ([#350](https://github.com/JCIOriente/baton/issues/350)) ([5a1e58c](https://github.com/JCIOriente/baton/commit/5a1e58c8daeaad5476a3d247f90645c1d4ba9c8b))
* **stacks:** Biome lint passes on warnings, so the TypeScript guide says to set required rules to error ([9189c13](https://github.com/JCIOriente/baton/commit/9189c13b56feaa317301831ededc4b75708c59c3))
* **stacks:** sibling-import example that can't match a deployable's own src ([#330](https://github.com/JCIOriente/baton/issues/330)) ([e926dd6](https://github.com/JCIOriente/baton/commit/e926dd60827d7affa2b803ee942888f0827390ed))
* **templates:** drop baton issue numbers from shipped templates and use cargo test --workspace in the example config ([#354](https://github.com/JCIOriente/baton/issues/354)) ([818fe06](https://github.com/JCIOriente/baton/commit/818fe06000697625e10c0a3704e1fe8f073baf33))
* **worktree:** fetch without credential prompts and with a timeout in clean and add ([#341](https://github.com/JCIOriente/baton/issues/341)) ([6ec5121](https://github.com/JCIOriente/baton/commit/6ec512166e0d5ec3abf93875b8a9e3843638198b))

## [0.7.0](https://github.com/JCIOriente/baton/compare/v0.6.0...v0.7.0) (2026-11-16)


### Features

* **cli:** baton handoff drafts the next session's prompt ([#162](https://github.com/JCIOriente/baton/issues/162)) ([364c117](https://github.com/JCIOriente/baton/commit/364c1176bff3bd7e2767c08129214d8c83f01706))
* **cli:** handoff template and pure core ([#161](https://github.com/JCIOriente/baton/issues/161)) ([567967b](https://github.com/JCIOriente/baton/commit/567967b144b8764b8569ccd7fb2d52be14d4cdda))
* **context:** make the user's-call rule always on ([#144](https://github.com/JCIOriente/baton/issues/144)) ([6788446](https://github.com/JCIOriente/baton/commit/67884462a6d049232e65d22b145b32948cf79419))
* **handoff:** /baton:handoff skill writes the next session's prompt ([#160](https://github.com/JCIOriente/baton/issues/160)) ([a2b1ee7](https://github.com/JCIOriente/baton/commit/a2b1ee7e5f38948f17eeddecda495a71c0ad29e9))
* **implement:** stop for a user's call and log every other choice as a ruling ([#148](https://github.com/JCIOriente/baton/issues/148)) ([664b17a](https://github.com/JCIOriente/baton/commit/664b17aa1c3163e8ab59c514632343ec160704fb))
* **integrate:** list implementation rulings in the PR body ([#149](https://github.com/JCIOriente/baton/issues/149)) ([57989f7](https://github.com/JCIOriente/baton/commit/57989f7f97ebbef5c26480cee3c1d5f7245e4de8))
* **parallel:** context-budget rules and pointers to baton:handoff ([#159](https://github.com/JCIOriente/baton/issues/159)) ([ad58a4c](https://github.com/JCIOriente/baton/commit/ad58a4c635b9bf3dd2c45463bb493cb4ce86f261))
* **plan:** ask to approve the plan and choose how to run it ([#146](https://github.com/JCIOriente/baton/issues/146)) ([c1e42ef](https://github.com/JCIOriente/baton/commit/c1e42ef5468a0c705e25830bbceddcde8e499cdb))
* **spec:** ask the user to pick an approach before writing anything ([#147](https://github.com/JCIOriente/baton/issues/147)) ([c22ca65](https://github.com/JCIOriente/baton/commit/c22ca65a03b908361c62618536d49dc559b7978a))

## [0.6.0](https://github.com/JCIOriente/baton/compare/v0.5.0...v0.6.0) (2026-11-08)


### Features

* **status:** list named worktrees too, not only task worktrees ([#127](https://github.com/JCIOriente/baton/issues/127)) ([470de8b](https://github.com/JCIOriente/baton/commit/470de8b3af324094984f30e66f7eae9fda82a8c9))
* **worktree:** add `baton worktree clean` to remove worktrees whose PR is merged or closed ([#121](https://github.com/JCIOriente/baton/issues/121)) ([49e88c1](https://github.com/JCIOriente/baton/commit/49e88c1f652dceccc109b2b2aee0635390e60c21))


### Bug Fixes

* **cli:** print help for `--help` on any command and report option errors without a stack trace ([#120](https://github.com/JCIOriente/baton/issues/120)) ([5431902](https://github.com/JCIOriente/baton/commit/54319023708310d6f892c4e321d687f47890024c))
* **integrate:** clean up with `baton worktree clean` from the main checkout, since gh may already remove the worktree ([#128](https://github.com/JCIOriente/baton/issues/128)) ([5bbf81a](https://github.com/JCIOriente/baton/commit/5bbf81a69bb0598f2cf7e72c3e5258eaf370f352))
* **worktree:** fetch an unfetched PR head in `worktree clean` instead of giving a hint that can't work ([#126](https://github.com/JCIOriente/baton/issues/126)) ([6152e89](https://github.com/JCIOriente/baton/commit/6152e89c85ef7814864b1645907baa4378df625f))

## [0.5.0](https://github.com/JCIOriente/baton/compare/v0.4.0...v0.5.0) (2026-11-07)


### Features

* **plan:** give each task an Interfaces block and add failure-mode rows to the coverage check ([#90](https://github.com/JCIOriente/baton/issues/90)) ([4e638a1](https://github.com/JCIOriente/baton/commit/4e638a1890609aca44dd2c259e9f58bafaa06dac))
* **review:** bounded fix loop with scoped re-reviews, a 5-round cap and RED/GREEN evidence ([#92](https://github.com/JCIOriente/baton/issues/92)) ([896fa8f](https://github.com/JCIOriente/baton/commit/896fa8f13a7899c0e855475b025660a4f023d6ff))
* **review:** reviewers list what they declined to judge, and briefs are dispatched as written ([#96](https://github.com/JCIOriente/baton/issues/96)) ([0ccb77e](https://github.com/JCIOriente/baton/commit/0ccb77e8428f642b0565f0d93b435aa74766902f))
* **spec:** ask only what changes the build, and say so when one approach is the only sensible one ([#113](https://github.com/JCIOriente/baton/issues/113)) ([46377aa](https://github.com/JCIOriente/baton/commit/46377aad3752460fdf6b9bc2ecf66314af9ede8b))
* **spec:** check each spec with a fresh builder subagent before asking for approval ([#88](https://github.com/JCIOriente/baton/issues/88)) ([ea8c44b](https://github.com/JCIOriente/baton/commit/ea8c44b29bfdc5c5127a31fa5cdddee68ef4f097))


### Bug Fixes

* **deps:** apply with the normal add, handle a failed worktree audit, stop on two lockfiles per ecosystem ([#84](https://github.com/JCIOriente/baton/issues/84)) ([5c61fd4](https://github.com/JCIOriente/baton/commit/5c61fd4a17462cdd62941a096c326e7077af1504))
* **deps:** keep the baton:deps skill under its word budget ([#108](https://github.com/JCIOriente/baton/issues/108)) ([2748f37](https://github.com/JCIOriente/baton/commit/2748f376e1adc20f492e6d05f2bd2fb7afacbcd7))
* **deps:** run each package manager's own frozen install after a restore and report its result ([#105](https://github.com/JCIOriente/baton/issues/105)) ([bd61aa8](https://github.com/JCIOriente/baton/commit/bd61aa8c759c0b7dc72a9f8bc5ce008f9fe80309))
* **deps:** vet the chosen version's deprecation and peers under yarn berry ([#94](https://github.com/JCIOriente/baton/issues/94)) ([b415210](https://github.com/JCIOriente/baton/commit/b415210116539b453d9dba31060f2a00128c582c))
* **provenance:** track superpowers from the 2026-10-28 triage and report drift only for adapted files ([#98](https://github.com/JCIOriente/baton/issues/98)) ([4c7f0b4](https://github.com/JCIOriente/baton/commit/4c7f0b4eb18e1205fb22938052536730b9c4e7b0))
* **release:** don't re-run a superseded publish while the release run list fails, and judge newer versions by npm latest or a newer successful publish ([#104](https://github.com/JCIOriente/baton/issues/104)) ([11d4a4c](https://github.com/JCIOriente/baton/commit/11d4a4c524db4b6037257c28714e376a74de91cd))
* **release:** stop the release workflow comment claiming release-please holds no credentials ([#100](https://github.com/JCIOriente/baton/issues/100)) ([85aad87](https://github.com/JCIOriente/baton/commit/85aad87d5b873260e2e42569365d7774ff3efdf5))
* **release:** trimmed release workflow comment names only the kept publish target ([#79](https://github.com/JCIOriente/baton/issues/79)) ([e470af5](https://github.com/JCIOriente/baton/commit/e470af5a7ccc827ebc34bdf6adbb4ea4a8784ef9))
* **release:** wait for a newer pending publish before re-running a superseded one ([#82](https://github.com/JCIOriente/baton/issues/82)) ([791850d](https://github.com/JCIOriente/baton/commit/791850d2e219ba635480f7f799670e007cfaf413))
* **review:** count spec-ruled plan findings toward the round cap and let a fix ruling at the cap run two more rounds ([#107](https://github.com/JCIOriente/baton/issues/107)) ([3e3b842](https://github.com/JCIOriente/baton/commit/3e3b842a088d7cfec78ee2426baf70d942b1e44f))

## [0.4.0](https://github.com/JCIOriente/baton/compare/v0.3.0...v0.4.0) (2026-11-06)


### ⚠ BREAKING CHANGES

* **hooks:** every edit happens in a linked worktree ([#57](https://github.com/JCIOriente/baton/issues/57))

### Features

* **cli:** add hooks.worktreeOnly and baton worktree add ([#55](https://github.com/JCIOriente/baton/issues/55)) ([1671b11](https://github.com/JCIOriente/baton/commit/1671b1196acd819b8138190f98fc9799b56350f5))
* **cli:** doctor recognises the old publish layout ([#69](https://github.com/JCIOriente/baton/issues/69)) ([56ae6f0](https://github.com/JCIOriente/baton/commit/56ae6f01c3a49e033cfbc319220bb01ed8db3803))
* **cli:** git worktree guard, baton hooks install, doctor and context checks ([#59](https://github.com/JCIOriente/baton/issues/59)) ([67e323c](https://github.com/JCIOriente/baton/commit/67e323c3a94e5d91db77003f40c78f2a04794038))
* **deps:** always-on context line and pointers to baton:deps ([#76](https://github.com/JCIOriente/baton/issues/76)) ([e4a3c21](https://github.com/JCIOriente/baton/commit/e4a3c21684b46e1d4674a4f048c723cbee92015a))
* **deps:** vet dependencies with baton:deps before adding or upgrading them ([#71](https://github.com/JCIOriente/baton/issues/71)) ([0b4e4bd](https://github.com/JCIOriente/baton/commit/0b4e4bdc3a7ef80890955d3fd05df62a03ae3040))
* **hooks:** every edit happens in a linked worktree ([#57](https://github.com/JCIOriente/baton/issues/57)) ([a4ccb2e](https://github.com/JCIOriente/baton/commit/a4ccb2e4a131781b05a8911c9a896524ecf548ab))
* **init:** set up the publish environment and print the trusted-publisher checklist ([#73](https://github.com/JCIOriente/baton/issues/73)) ([09d7277](https://github.com/JCIOriente/baton/commit/09d72773f729e6cdcb0fae9f8dc11873fe484c58))
* **release:** baton:release gates on a dry run and handles approval, registry checks, failures and rollback ([#66](https://github.com/JCIOriente/baton/issues/66)) ([4c1712c](https://github.com/JCIOriente/baton/commit/4c1712c1159f6eea70795908ec7020d9c1d4437a))
* **release:** one approved publish job, npm before crates, and a dry run ([#68](https://github.com/JCIOriente/baton/issues/68)) ([b1e58df](https://github.com/JCIOriente/baton/commit/b1e58df513225c03261c7e1ebf91451a4a9146f7))
* **skills:** specs, plans, backlog write-backs and lessons happen in a worktree ([#70](https://github.com/JCIOriente/baton/issues/70)) ([1e3119c](https://github.com/JCIOriente/baton/commit/1e3119cbdf4748d15610be5ad7c3ec2d7312b639))

## [0.3.0](https://github.com/JCIOriente/baton/compare/v0.2.0...v0.3.0) (2026-11-06)


### Features

* **release:** baton done refuses PR bodies that misuse the commit override marker ([#43](https://github.com/JCIOriente/baton/issues/43)) ([00daded](https://github.com/JCIOriente/baton/commit/00daded9f9550de666347ce34fed2ccc07ce2efd))
* **release:** run workflows on ubuntu-26.04 and Node 26 ([#40](https://github.com/JCIOriente/baton/issues/40)) ([de68abe](https://github.com/JCIOriente/baton/commit/de68abe59bab53270bd983ab31604d448bd761c3))
* **release:** update a release PR that is behind the base branch before merging ([#44](https://github.com/JCIOriente/baton/issues/44)) ([fdc78eb](https://github.com/JCIOriente/baton/commit/fdc78eb16028c2369f37aaf04f9b0950c0410c9e))

## [0.2.0](https://github.com/JCIOriente/baton/compare/v0.1.0...v0.2.0) (2026-11-06)


### ⚠ BREAKING CHANGES

* move to JCIOriente/baton and rename the marketplace to jcioriente; reinstall with `claude plugin marketplace add JCIOriente/baton` then `claude plugin install baton@jcioriente`

### Features

* **commits:** commit messages are subject only unless the why needs a short body of at most two paragraphs ([b54cd2c](https://github.com/JCIOriente/baton/commit/b54cd2c66b14c88594d3eee0aaf0644f9ba732c5))
* **config:** opt-in release config and the CHANGELOG guard in baton done ([#29](https://github.com/JCIOriente/baton/issues/29)) ([d7c8c70](https://github.com/JCIOriente/baton/commit/d7c8c70b68a34e63495aa06f811cb8ae6e518367))
* **evals:** skill trigger evals (`make evals`), one case per skill plus negative cases ([4f247a3](https://github.com/JCIOriente/baton/commit/4f247a379a5c2887032ba7450548231ac944a461))
* **init:** opt-in release-please setup with v tags and a protected release token ([#31](https://github.com/JCIOriente/baton/issues/31)) ([a215ba5](https://github.com/JCIOriente/baton/commit/a215ba5bbc504e13b79d95441637374d8a216c7a))
* **init:** suggest squash commits that use the PR title and body ([#16](https://github.com/JCIOriente/baton/issues/16)) ([284fa8f](https://github.com/JCIOriente/baton/commit/284fa8f486718f49a98079f1dfc417fbe1c82578))
* **integrate:** PR body is two short paragraphs, no attribution lines ([#8](https://github.com/JCIOriente/baton/issues/8)) ([5f7ca5d](https://github.com/JCIOriente/baton/commit/5f7ca5d6a4b448b774e41798b37a3833f622eb0d))
* **integrate:** PR title rules for type, breaking changes and the changelog ([#28](https://github.com/JCIOriente/baton/issues/28)) ([4388daa](https://github.com/JCIOriente/baton/commit/4388daaa2464fb008830d12649ce01faf6787b41))
* move to JCIOriente/baton and rename the marketplace to jcioriente; reinstall with `claude plugin marketplace add JCIOriente/baton` then `claude plugin install baton@jcioriente` ([db743da](https://github.com/JCIOriente/baton/commit/db743da38186faf1aec3e05983cd33d49bacf64f))
* **release:** baton generates its changelog, versions and v tags with release-please ([#32](https://github.com/JCIOriente/baton/issues/32)) ([4790185](https://github.com/JCIOriente/baton/commit/4790185f61ccf1594d867285bcc9ec68efb61522))
* **release:** on-demand baton:release skill to check, fix and cut releases ([#30](https://github.com/JCIOriente/baton/issues/30)) ([c9dedd9](https://github.com/JCIOriente/baton/commit/c9dedd9315beb6d3a4abdfe459a5a3e0dba021ec))
* **release:** publish to npm and crates.io from the release with credential-free builds ([#33](https://github.com/JCIOriente/baton/issues/33)) ([48b834e](https://github.com/JCIOriente/baton/commit/48b834e0a4265f1903816b376cdf745b287682f5))
* **workflow:** route bugs and failing tests to baton:debug even when the cause looks obvious ([4f247a3](https://github.com/JCIOriente/baton/commit/4f247a379a5c2887032ba7450548231ac944a461))


### Bug Fixes

* **spec:** write an ADR only for choices later specs must follow ([#5](https://github.com/JCIOriente/baton/issues/5)) ([62c9884](https://github.com/JCIOriente/baton/commit/62c988490c1aa496330895b68c46a2a6a3476ea5))

## 0.1.0 — 2026-10-22

First public release.

- Workflow skills: workflow, init, spec, plan, backlog, implement, verify, review, integrate,
  parallel, debug, retro.
- `baton` CLI: race-safe claims on GitHub Issues, one worktree per task with setup and a baseline
  run, project-defined validation, reviewer selection, PR creation with a review gate, `doctor`
  and `upstream` drift checks.
- Opt-in stack guides (TypeScript, JavaScript, React, Node, Rust, tokio-postgres, Postgres, API,
  OpenAPI, i18n, E2E) and reviewer briefs.
- Hooks: session context, optional fact gate.
