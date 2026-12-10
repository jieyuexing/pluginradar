import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeNewPostSinceIso,
  extractExternalGithubRepos,
  partitionCandidates,
} from "../scripts/mine-report.mjs";

test("extractExternalGithubRepos 仅提取外部仓库，排除上游自身与非仓库路径", () => {
  const text = [
    "参考 https://github.com/pingdotgg/t3code/pull/40222 与 https://github.com/PingDotGG/T3Code",
    "以及 https://github.com/features/actions 和 https://github.com/orgs/pingdotgg",
    "可用原型：https://github.com/default-student/t3code.git，另见 https://github.com/alice/my-plugin).",
  ].join("\n");
  assert.deepEqual(extractExternalGithubRepos(text), [
    "default-student/t3code",
    "alice/my-plugin",
  ]);
});

test("computeNewPostSinceIso 默认取 14 天窗口，更早的 since 不被截短", () => {
  const now = new Date("2026-12-10T10:00:00Z");
  assert.equal(computeNewPostSinceIso("2026-12-03T00:00:00Z", now), "2026-11-26T00:00:00Z");
  assert.equal(computeNewPostSinceIso("2026-11-01T00:00:00Z", now), "2026-11-01T00:00:00Z");
});

test("partitionCandidates 区分近 14 天新帖、窗口内老帖新评外部仓与老帖关键词附表且不重复", () => {
  const mk = (number, createdAt, upvoteCount, keywordHit) => ({
    number,
    title: `Discussion #${number}`,
    url: `https://github.com/pingdotgg/t3code/discussions/${number}`,
    createdAt,
    updatedAt: "2026-12-08T00:00:00Z",
    upvoteCount,
    comments: { totalCount: 3 },
    keywordHit,
  });

  const hits = [
    mk(1, "2026-12-01T00:00:00Z", 5, false),   // 近 14 天新帖 → 主池 new-post
    mk(2, "2026-04-22T00:00:00Z", 76, true),   // 老帖，窗口内新评论含外部仓 → 主池 ext-repo-comment（不重复进附表）
    mk(3, "2026-08-18T00:00:00Z", 11, true),   // 老帖，窗口内只有纯文字新评，但 ≥8 赞且命中关键词 → 附表
    mk(4, "2026-09-01T00:00:00Z", 20, false),  // 老帖，历史评论含外部仓但窗口外，未命中关键词 → 跳过
    mk(5, "2026-09-10T00:00:00Z", 6, true),    // 老帖，<8 赞，窗口内仅提及上游自身链接 → 跳过
  ];

  const commentsByNumber = new Map([
    [2, [{ createdAt: "2026-12-05T00:00:00Z", bodyText: "试跑了 https://github.com/someone/t3code-fork" }]],
    [3, [{ createdAt: "2026-12-06T00:00:00Z", bodyText: "纯文字补充，没有链接" }]],
    [4, [{ createdAt: "2026-11-01T00:00:00Z", bodyText: "旧链接 https://github.com/old/repo" }]],
    [5, [{ createdAt: "2026-12-07T00:00:00Z", bodyText: "看 https://github.com/pingdotgg/t3code/issues/1" }]],
  ]);
  const bodiesByNumber = new Map([
    [1, "新帖正文"],
    [2, "老帖正文"],
  ]);

  const out = partitionCandidates({
    hits,
    commentsByNumber,
    bodiesByNumber,
    sinceIso: "2026-12-03T00:00:00Z",
    newPostSinceIso: "2026-11-26T00:00:00Z",
  });

  assert.deepEqual(
    out.candidates.map((c) => ({ number: c.number, reason: c.reason, externalRepos: c.externalRepos })),
    [
      { number: 2, reason: "ext-repo-comment", externalRepos: ["someone/t3code-fork"] },
      { number: 1, reason: "new-post", externalRepos: undefined },
    ],
  );
  assert.deepEqual(out.oldKeywordCandidates.map((c) => c.number), [3]);
  assert.deepEqual(out.stats, {
    totalQualified: 5,
    newPostSinceDate: "2026-11-26",
    newPostCount: 1,
    extRepoCommentCount: 1,
    oldKeywordAppendixCount: 1,
    omittedOldCount: 2,
  });
});
