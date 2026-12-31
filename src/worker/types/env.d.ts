/**
 * `worker-configuration.d.ts`（`cf workers types` で自動生成）は D1/KV/Queue の
 * バインディングのみを型付けする。シークレット・環境変数（`.dev.vars` /
 * `cf workers secrets update`）は `cloudflare.config.ts` の `bindings.secret()` のみで
 * 宣言しており `vars` に載せていないため自動生成
 * されず、ここで宣言をマージして型を補う。
 *
 * - VAPID_PUBLIC_KEY: Web Push用VAPID公開鍵（base64url、秘匿不要）
 * - VAPID_PRIVATE_KEY: Web Push用VAPID秘密鍵（JWK形式のJSON文字列、要秘匿）
 * - VAPID_ADMIN_CONTACT: VAPID JWTのsubに使う連絡先（mailto: 形式等）
 * - AI: Workers AI。development / test は remote 必須のためバインドしない
 * - DAILY_INPUT_QUEUE / DAILY_INPUT_MODEL: デイリーインプット生成。設定正本は cloudflare.config.ts
 */
interface Env {
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_ADMIN_CONTACT: string;
  /** preview モードには無いが、本番・テスト Worker では必須 */
  PUSH_QUEUE: Queue;
  /** development / test には無いが、本番・preview では必須 */
  AI: Ai;
  DAILY_INPUT_QUEUE: Queue;
  DAILY_INPUT_MODEL: string;
}

declare namespace Cloudflare {
  interface Env {
    VAPID_PUBLIC_KEY: string;
    VAPID_PRIVATE_KEY: string;
    VAPID_ADMIN_CONTACT: string;
    PUSH_QUEUE: Queue;
    AI: Ai;
    DAILY_INPUT_QUEUE: Queue;
    DAILY_INPUT_MODEL: string;
  }
}