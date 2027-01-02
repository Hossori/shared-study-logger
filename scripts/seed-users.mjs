#!/usr/bin/env node
/**
 * 初期ユーザー・グループ・学習記録投入用シードスクリプト。
 *
 * このアプリは固定アカウント方式（自己登録なし、管理者が事前にユーザーをDBに登録する）を
 * 採用しているため、サンプルユーザー2名（管理者・テストユーザー）・サンプルグループ3件・
 * グループメンバーシップ・学習記録（2つ目のグループに61件: 偶数indexはテストユーザー投稿、
 * 奇数indexは管理者投稿 → test=30 / admin=31）を投入する。
 *
 * パスワードはWeb CryptoのPBKDF2（SHA-256, 100,000 iterations, 32byte導出）で
 * ハッシュ化する。これは `src/worker/lib/auth.ts`（backend-auth）で実装される
 * ログイン検証ロジックと同一アルゴリズムを使う想定。
 *
 * 使い方:
 *   node scripts/seed-users.mjs            # ローカルD1(--local)に投入（重複は無視）
 *   node scripts/seed-users.mjs --reset    # ローカルD1を削除してからマイグレーション→投入
 *   ALLOW_REMOTE_SEED=1 node scripts/seed-users.mjs --remote   # 本番D1(--remote)に投入
 *
 * 生成したSQLは `scripts/.seed-output.sql` にも書き出すので、
 * `cf d1 raw` が使えない環境では手動実行することもできる。
 */
import { webcrypto } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

/** 本番・ローカル D1 の UUID（`cloudflare.config.ts` の DB バインドと一致） */
const PROD_D1_ID = "de455ad0-4b51-491f-aaab-92e456e0ed37";
const PBKDF2_ITERATIONS = 100_000;
/** Vite plugin v2 / `vite dev` が使うローカル永続化ディレクトリ（`cf` の既定） */
const LOCAL_PERSIST_TO = ".cloudflare/state";

/** @type {{ id: string, email: string, password: string, displayName: string, role: "ADMIN" | "USER" }[]} */
const SAMPLE_USERS = [
  {
    id: "00000000-0000-4000-a000-000000000001",
    email: "admin@example.com",
    password: "ChangeMe123!",
    displayName: "管理者",
    role: "ADMIN",
  },
  {
    id: "00000000-0000-4000-a000-000000000005",
    email: "test@example.com",
    password: "ChangeMe123!",
    displayName: "テストユーザー",
    role: "USER",
  },
];

/** 学習記録の投稿者（管理者 / テストユーザー） */
const SEED_ADMIN_USER_ID = SAMPLE_USERS[0].id;
const SEED_TEST_USER_ID = SAMPLE_USERS[1].id;

/**
 * 学習記録の投稿者を index（1始まり）から決定する。
 * 偶数 index → テストユーザー、奇数 index → 管理者（61件なら test=30 / admin=31）。
 * @param {number} index
 * @returns {string}
 */
function resolveRecordAuthorId(index) {
  return index % 2 === 0 ? SEED_TEST_USER_ID : SEED_ADMIN_USER_ID;
}

/** @type {{ name: string, recordCount: number }[]} */
const SAMPLE_GROUPS = [
  { name: "サンプル学習グループ", recordCount: 0 },
  { name: "テストグループ2", recordCount: 61 },
  { name: "テストグループ3", recordCount: 0 },
];

/** 再実行しても同じ行を指す固定ID（INSERT OR IGNORE と組み合わせて冪等にする） */
const SEED_GROUP_IDS = [
  "00000000-0000-4000-a000-000000000002",
  "00000000-0000-4000-a000-000000000003",
  "00000000-0000-4000-a000-000000000004",
];

/** 学習記録の学習日時の基準（新しい順に1日ずつ遡る） */
const SEED_RECORDS_BASE_DATETIME = Date.parse("2026-08-01T12:00:00.000Z");

/** @returns {string} 16byteのランダムsalt(hex文字列) */
function generateSaltHex() {
  const bytes = webcrypto.getRandomValues(new Uint8Array(16));
  return Buffer.from(bytes).toString("hex");
}

/**
 * PBKDF2(SHA-256)でパスワードをハッシュ化する。
 * `src/worker/lib/auth.ts` の検証ロジックと合わせること。
 * @param {string} password
 * @param {string} saltHex
 * @returns {Promise<string>} 導出鍵のhex文字列(32byte)
 */
async function hashPassword(password, saltHex) {
  const salt = Buffer.from(saltHex, "hex");
  const keyMaterial = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derivedBits = await webcrypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return Buffer.from(derivedBits).toString("hex");
}

/** SQL文字列リテラル用にシングルクォートをエスケープする */
function sqlEscape(value) {
  return value.replace(/'/g, "''");
}

/**
 * シード学習記録の固定UUID（1始まり）。
 * @param {number} index
 * @returns {string}
 */
function seedRecordId(index) {
  return `00000000-0000-4000-b000-${String(index).padStart(12, "0")}`;
}

/**
 * @param {string} groupId
 * @param {number} count
 * @param {(index: number) => string} resolveUserId index（1始まり）→投稿者 user_id
 * @returns {string[]}
 */
function buildStudyRecordStatements(groupId, count, resolveUserId) {
  const dayMs = 24 * 60 * 60 * 1000;
  const statements = [];

  for (let i = 1; i <= count; i++) {
    const userId = resolveUserId(i);
    const studyDatetime = new Date(
      SEED_RECORDS_BASE_DATETIME - (i - 1) * dayMs,
    ).toISOString();
    const createdAt = studyDatetime;
    const title = `サンプル学習記録 ${i}`;
    const memo = i % 3 === 0 ? `シード用メモ ${i}` : null;
    const memoSql = memo === null ? "NULL" : `'${sqlEscape(memo)}'`;

    statements.push(
      `INSERT OR IGNORE INTO study_records (id, group_id, user_id, study_datetime, title, duration_minutes, memo, created_at, updated_at) VALUES ('${seedRecordId(i)}', '${groupId}', '${userId}', '${studyDatetime}', '${sqlEscape(title)}', 60, ${memoSql}, '${createdAt}', '${createdAt}');`,
    );
  }

  return statements;
}

async function buildSeedSql() {
  const now = new Date().toISOString();

  const userStatements = await Promise.all(
    SAMPLE_USERS.map(async (user) => {
      const salt = generateSaltHex();
      const passwordHash = await hashPassword(user.password, salt);
      return `INSERT OR IGNORE INTO users (id, email, password_hash, password_salt, password_iterations, display_name, role, created_at) VALUES ('${user.id}', '${sqlEscape(user.email)}', '${passwordHash}', '${salt}', ${PBKDF2_ITERATIONS}, '${sqlEscape(user.displayName)}', '${user.role}', '${now}');`;
    }),
  );

  const statements = [
    ...userStatements,
    // INSERT OR IGNORE では既存行の role が変わらないため、サンプル管理者を明示的に ADMIN にする
    `UPDATE users SET role = 'ADMIN' WHERE id = '${SEED_ADMIN_USER_ID}';`,
    ...SAMPLE_GROUPS.flatMap((group, i) => {
      const groupId = SEED_GROUP_IDS[i];
      return [
        `INSERT OR IGNORE INTO groups (id, name, created_at) VALUES ('${groupId}', '${sqlEscape(group.name)}', '${now}');`,
        ...SAMPLE_USERS.map(
          (user) =>
            `INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES ('${groupId}', '${user.id}', '${now}');`,
        ),
        ...buildStudyRecordStatements(
          groupId,
          group.recordCount,
          resolveRecordAuthorId,
        ),
      ];
    }),
  ];

  return {
    sql: statements.join("\n"),
    users: SAMPLE_USERS,
    groupIds: SEED_GROUP_IDS,
  };
}

function cfBinPath(projectRoot) {
  return path.join(projectRoot, "node_modules", "cf", "bin", "cf");
}

function runCf(projectRoot, args) {
  // cf の bin は拡張子なしの JS で、Windows では直接起動できない（ENOENT）ため Node 経由で実行する
  execFileSync(process.execPath, [cfBinPath(projectRoot), ...args], {
    stdio: "inherit",
    cwd: projectRoot,
  });
}

/**
 * 手動実行用の案内文を返す。
 * Windows では cmd ラッパーの文字数制限（8191文字）と改行の問題を避け、PowerShell 向けの形にする。
 * @param {string} databaseId
 * @param {string} outputPath
 * @param {boolean} remote
 * @returns {string}
 */
function manualCfRawHint(databaseId, outputPath, remote) {
  const target = `${databaseId}${remote ? "" : " --local"}`;
  if (process.platform === "win32") {
    return `手動で実行する場合（PowerShell）: node node_modules/cf/bin/cf d1 raw ${target} --sql ([IO.File]::ReadAllText('${outputPath}'))`;
  }
  return `手動で実行する場合: pnpm exec cf d1 raw ${target} --sql "$(cat ${outputPath})"`;
}

function resetLocalDb(projectRoot) {
  const cfBin = cfBinPath(projectRoot);
  if (!existsSync(cfBin)) {
    throw new Error(
      `cf CLI が見つかりません: ${cfBin}\n` +
        "`pnpm install` を実行してから再試行してください。",
    );
  }

  const d1StatePaths = [
    path.join(projectRoot, LOCAL_PERSIST_TO, "v3", "d1"),
    path.join(projectRoot, ".wrangler", "state", "v3", "d1"),
  ];
  let removed = false;
  for (const d1StatePath of d1StatePaths) {
    if (!existsSync(d1StatePath)) {
      continue;
    }
    try {
      rmSync(d1StatePath, { recursive: true, force: true });
      console.log(`# ローカルD1をリセットしました: ${d1StatePath}`);
      removed = true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const wrapped = new Error(
        `ローカルD1の削除に失敗しました: ${detail}\n` +
          `D1の sqlite ファイルがロックされている可能性があります。` +
          ` pnpm dev を停止してから再実行してください。`,
      );
      wrapped.cause = error;
      throw wrapped;
    }
  }
  if (!removed) {
    console.log("# ローカルD1は未作成のためリセットはスキップしました。");
  }
}

function main() {
  const args = process.argv.slice(2);
  const remote = args.includes("--remote");
  const skipExecute = args.includes("--sql-only");
  const reset = args.includes("--reset");

  if (reset && remote) {
    console.error("❌ --reset はローカル専用です。--remote と併用できません。");
    process.exitCode = 1;
    return;
  }

  if (remote && process.env.ALLOW_REMOTE_SEED !== "1") {
    console.error(
      "❌ --remote は ALLOW_REMOTE_SEED=1 のときだけ実行できます。本番投入後はサンプルパスワードを必ず変更してください。",
    );
    process.exitCode = 1;
    return;
  }

  return buildSeedSql().then(({ sql, users, groupIds }) => {
    const projectRoot = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
    );
    const outputPath = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      ".seed-output.sql",
    );
    writeFileSync(outputPath, sql + "\n", "utf8");

    console.log("# 生成したSQL:");
    console.log(sql);
    console.log(`\n# ${outputPath} に書き出しました。`);
    users.forEach((user, i) => {
      console.log(
        `# サンプルユーザー[${i}]: ${user.email} / ${user.password} (${user.displayName}, ${user.role})`,
      );
      console.log(`# user[${i}].id = ${user.id}`);
    });
    groupIds.forEach((id, i) => {
      const group = SAMPLE_GROUPS[i];
      if (group.recordCount === 0) {
        console.log(`# group[${i}].id = ${id} (${group.name}, records=0)`);
        return;
      }
      let testAuthorCount = 0;
      let adminAuthorCount = 0;
      for (let r = 1; r <= group.recordCount; r++) {
        if (resolveRecordAuthorId(r) === SEED_TEST_USER_ID) {
          testAuthorCount += 1;
        } else {
          adminAuthorCount += 1;
        }
      }
      console.log(
        `# group[${i}].id = ${id} (${group.name}, records=${group.recordCount}: test=${testAuthorCount}, admin=${adminAuthorCount})`,
      );
    });

    if (skipExecute) {
      console.log(
        "\n--sql-only が指定されたため cf d1 raw の自動実行はスキップしました。",
      );
      console.log(manualCfRawHint(PROD_D1_ID, outputPath, remote));
      return;
    }

    const databaseId = PROD_D1_ID;
    const sqlFromFile = readFileSync(outputPath, "utf8");
    const localArgs = remote ? [] : ["--local", "--persist-to", LOCAL_PERSIST_TO];
    try {
      if (reset) {
        resetLocalDb(projectRoot);
        console.log(
          `\n# cf d1 migrations apply ${PROD_D1_ID} --local --persist-to ${LOCAL_PERSIST_TO} を実行します...`,
        );
        runCf(projectRoot, [
          "d1",
          "migrations",
          "apply",
          PROD_D1_ID,
          "--local",
          "--persist-to",
          LOCAL_PERSIST_TO,
        ]);
      }

      console.log(
        `\n# cf d1 raw ${databaseId} ${remote ? "(remote)" : "--local"} --sql <seed> を実行します...`,
      );
      runCf(projectRoot, [
        "d1",
        "raw",
        databaseId,
        ...localArgs,
        "--sql",
        sqlFromFile,
      ]);
      console.log("\n✅ シード投入が完了しました。");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        "\n⚠️ シード投入の自動実行に失敗しました（ローカルD1の削除失敗・ファイルロック、マイグレーション/raw の失敗、未ログインなどが考えられます）。",
      );
      console.error(`原因: ${message}`);
      console.error(manualCfRawHint(databaseId, outputPath, remote));
      process.exitCode = 1;
    }
  });
}

main();
