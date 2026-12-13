import { expect, test } from "@playwright/test";
import {
  currentClientApiVersionHeaders,
  loginAsAdmin,
  loginAsUser,
  openPostModal,
  openStudyDatetimeDialog,
  fillStudyDatetime,
  fillStudyDatetimeScroll,
  fillStudyDatetimeWithoutDuration,
  setStudyDurationFromPicker,
  switchToAnalogStudyTimeInput,
  switchToScrollStudyTimeInput,
  SEED_ADMIN,
} from "./helpers";
import { FUTURE_STUDY_DATETIME_WARNING } from "../src/react-app/features/records/form/recordFormUtils";
import { STUDY_DURATION_HELP_TEXT } from "../src/react-app/features/records/form/recordFormUtils";

test.describe.configure({ mode: "serial" });

test("未認証で / は /login へリダイレクト", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByRole("heading", { name: "学習記録シェア" }),
  ).toBeVisible();
});

test("ログイン失敗でエラー表示", async ({ page }) => {
  await page.goto("/login");
  const emailByLabel = page.getByLabel("メールアドレス");
  await expect(emailByLabel).toHaveAttribute("id", "email");
  await expect(page.locator("#email")).toHaveAccessibleName("メールアドレス");
  await page.locator("#email-label").click();
  await expect(page.locator("#email")).not.toBeFocused();

  await page.locator("#email").fill(SEED_ADMIN.email);
  await page.locator("#password").fill("wrong-password");
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(
    page.getByText("メールアドレスまたはパスワードが正しくありません。"),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  await loginAsAdmin(page);
  await openPostModal(page);
  const titleByLabel = page.getByLabel("タイトル・学習内容");
  await expect(titleByLabel).toHaveAttribute("id", "post-title");
  await expect(page.locator("#post-title")).toHaveAccessibleName(
    "タイトル・学習内容",
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("heading", { name: "学習記録を投稿" }),
  ).toBeHidden();
});

test("ログイン成功でグループ切替が表示される", async ({ page }) => {
  await loginAsAdmin(page);
  const switcher = page.getByLabel("グループ切替");
  const single = page.getByText("サンプル学習グループ");
  await expect(switcher.or(single).first()).toBeVisible();
  await page.reload();
  await expect(switcher.or(single).first()).toBeVisible();

  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({
      status: 426,
      contentType: "application/json",
      body: JSON.stringify({
        error: "client_update_required",
        minimumClientApiVersion: "3.0.0",
      }),
    });
  });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "アプリの更新が必要です" }),
  ).toBeVisible();
  await expect(page).toHaveURL((url) => new URL(url).pathname === "/");
});

test("学習記録を投稿できる", async ({ page }) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  await switchToAnalogStudyTimeInput(page);
  await page.getByRole("button", { name: "ホームに戻る" }).click();
  await expect(
    page.getByRole("heading", { name: "📚 学習記録シェア" }),
  ).toBeVisible();
  try {
    await expect(page.getByLabel("グループ切替")).toBeVisible();

    await openPostModal(page);
    await page.getByRole("button", { name: "キャンセル" }).click();
    await expect(
      page.getByRole("heading", { name: "学習記録を投稿" }),
    ).toBeHidden();

    await openPostModal(page);
    const cancelButton = page.getByRole("button", { name: "キャンセル" });
    const cancelBox = await cancelButton.boundingBox();
    expect(cancelBox).not.toBeNull();
    if (!cancelBox) throw new Error("キャンセルボタンの座標を取得できません。");
    await page.locator("#post-title").pressSequentially("下書き");
    await page.mouse.click(
      cancelBox.x + cancelBox.width / 2,
      cancelBox.y + cancelBox.height / 2,
    );
    const discardDialog = page.getByRole("alertdialog");
    expect(await discardDialog.isVisible()).toBe(true);
    await expect(discardDialog).toBeInViewport();
    await page.mouse.click(10, 10);
    await expect(discardDialog).toBeVisible();
    await expect(discardDialog).toBeInViewport();
    await discardDialog.getByRole("button", { name: "編集に戻る" }).click();
    await expect(
      page.getByRole("heading", { name: "学習記録を投稿" }),
    ).toBeVisible();
    await expect(page.locator("#post-title")).toHaveValue("下書き");

    await page.getByRole("button", { name: "キャンセル" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "破棄する" })
      .click();
    await expect(
      page.getByRole("heading", { name: "学習記録を投稿" }),
    ).toBeHidden();

    const title = `e2e-record-${Date.now()}`;
    await openPostModal(page);

    const studyDatetimeHelp = page.getByRole("button", {
      name: "学習日時のヘルプ",
    });
    await studyDatetimeHelp.click();
    await expect(
      page.getByText("未設定の場合は投稿時刻が設定されます"),
    ).toBeVisible();
    await studyDatetimeHelp.click();
    await expect(
      page.getByText("未設定の場合は投稿時刻が設定されます"),
    ).toBeHidden();

    await page.getByRole("button", { name: "学習日時を設定" }).click();
    const datetimeDialog = page.getByRole("dialog", { name: "学習日時を設定" });
    await expect(datetimeDialog).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(datetimeDialog).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "学習記録を投稿" }),
    ).toBeVisible();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);

    await page.getByRole("button", { name: "学習日時を設定" }).click();
    await expect(datetimeDialog).toBeVisible();
    await datetimeDialog
      .getByRole("button", { name: "学習時間のヘルプ" })
      .click();
    await expect(page.getByText(STUDY_DURATION_HELP_TEXT)).toBeVisible();
    await datetimeDialog
      .getByRole("button", { name: "学習時間のヘルプ" })
      .click();
    await expect(page.getByText(STUDY_DURATION_HELP_TEXT)).toBeHidden();

    await fillStudyDatetime(page, "post", "2026-12-28", 12, 0);
    await setStudyDurationFromPicker(page, "post", {
      buttonName: "+10分",
      expectedLabel: "10分",
    });
    await page.locator("#post-title").fill(title);

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/records") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "投稿する" }).click();
    const response = await responsePromise;
    expect(
      response.ok(),
      `POST /records failed: ${response.status()} ${await response.text()}`,
    ).toBeTruthy();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    const card = page.locator("li").filter({ hasText: title });
    await expect(card.getByText("12:00-12:10")).toBeVisible();
    await expect(card.getByText("10分", { exact: true })).toBeVisible();

    await card.getByRole("button", { name: "リアクションを付ける" }).click();
    const addReactionPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/reactions") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "いいねを付ける" }).click();
    expect((await addReactionPromise).ok()).toBeTruthy();
    await expect(
      card.getByRole("button", { name: "いいねのリアクションを取り消す" }),
    ).toBeVisible();
    await expect(
      card.getByRole("button", { name: "いいねのリアクションを取り消す" }),
    ).not.toContainText("1");

    await page.keyboard.press("Escape");

    const listUsersPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/reactions") &&
        response.request().method() === "GET",
    );
    const stampChip = card.getByRole("button", {
      name: "いいねのリアクションを取り消す",
    });
    await stampChip.click({ delay: 600 });
    expect((await listUsersPromise).ok()).toBeTruthy();
    const userList = page
      .locator("[data-slot='popover-content']")
      .filter({ hasText: "管理者" });
    await expect(userList.getByText("管理者")).toBeVisible();
    await expect(userList.getByText("👍")).toBeVisible();

    await page.getByRole("heading", { name: title }).click();
    await expect(userList).toBeHidden();

    const removeReactionPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/reactions") &&
        response.request().method() === "DELETE",
    );
    await card
      .getByRole("button", { name: "いいねのリアクションを取り消す" })
      .click();
    expect((await removeReactionPromise).ok()).toBeTruthy();
    await expect(
      card.getByRole("button", { name: "いいねのリアクションを取り消す" }),
    ).toHaveCount(0);

    const datetimeOnlyTitle = `e2e-datetime-only-${Date.now()}`;
    await openPostModal(page);
    await fillStudyDatetimeWithoutDuration(page, "post", "2026-12-29", 9, 30);
    await page.locator("#post-title").fill(datetimeOnlyTitle);
    const datetimeOnlyResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/records") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "投稿する" }).click();
    expect((await datetimeOnlyResponse).ok()).toBeTruthy();
    const datetimeOnlyCard = page
      .locator("li")
      .filter({ hasText: datetimeOnlyTitle });
    await expect(datetimeOnlyCard.getByText("9:30")).toBeVisible();
    await expect(datetimeOnlyCard.getByText("～")).toHaveCount(0);
    await expect(datetimeOnlyCard.getByText(/^\d+分$/)).toHaveCount(0);

    await openPostModal(page);
    await page.getByRole("button", { name: "学習日時を設定" }).click();
    const overnightAnalogDialog = page.getByRole("dialog", {
      name: "学習日時を設定",
    });
    await fillStudyDatetime(page, "post", "2026-12-28", 23, 0);
    const endTrigger = overnightAnalogDialog.locator("#post-endTime");
    await endTrigger.click();
    const endPicker = page.locator("#post-end-time-picker");
    await endPicker.locator("#post-end-hour-10").click();
    await endPicker.locator("#post-end-minute-0").click();
    await expect(endTrigger).toContainText("翌10:00");
    const endLabelClipped = await endTrigger
      .locator("span")
      .first()
      .evaluate((element) => element.scrollWidth > element.clientWidth + 1);
    expect(endLabelClipped).toBe(false);
    const startBox = await overnightAnalogDialog
      .locator("#post-startTime")
      .boundingBox();
    const endBox = await endTrigger.boundingBox();
    expect(startBox).not.toBeNull();
    expect(endBox).not.toBeNull();
    if (startBox && endBox) {
      expect(Math.abs(startBox.width - endBox.width)).toBeLessThan(2);
    }
    await page.mouse.click(10, 10);
    await expect(overnightAnalogDialog).toBeHidden();
    await page.getByRole("button", { name: "キャンセル" }).click();
    await expect(
      page.getByRole("heading", { name: "学習記録を投稿" }),
    ).toBeHidden();

    await switchToScrollStudyTimeInput(page);
    await page.getByRole("button", { name: "ホームに戻る" }).click();
    await expect(
      page.getByRole("heading", { name: "📚 学習記録シェア" }),
    ).toBeVisible();

    await openPostModal(page);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowDate = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    await openStudyDatetimeDialog(page, "学習記録を投稿");
    const scrollDatetimeDialog = page.getByRole("dialog", {
      name: "学習日時を設定",
    });
    await scrollDatetimeDialog
      .getByText("時刻を設定する", { exact: true })
      .click();
    await fillStudyDatetimeScroll(page, "post", tomorrowDate, "10:00");
    await expect(
      scrollDatetimeDialog.getByText(FUTURE_STUDY_DATETIME_WARNING),
    ).toBeVisible();
    await scrollDatetimeDialog.getByRole("button", { name: "OK" }).click();
    await expect(
      page.getByText(FUTURE_STUDY_DATETIME_WARNING).first(),
    ).toBeVisible();

    const overnightTitle = `e2e-scroll-overnight-${Date.now()}`;
    await page.locator("#post-title").fill(overnightTitle);
    await openStudyDatetimeDialog(page, "学習記録を投稿");
    await scrollDatetimeDialog
      .getByText("時間帯を設定する", { exact: true })
      .click();
    await fillStudyDatetimeScroll(page, "post", "2026-12-28", "23:00", "01:30");
    await scrollDatetimeDialog.getByRole("button", { name: "OK" }).click();

    const scrollPostPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/records") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "投稿する" }).click();
    expect((await scrollPostPromise).ok()).toBeTruthy();

    const overnightCard = page
      .locator("li")
      .filter({ hasText: overnightTitle });
    await expect(overnightCard.getByText("23:00-翌1:30")).toBeVisible();
  } finally {
    await switchToScrollStudyTimeInput(page);
  }
});

test("自分の学習記録を削除できる", async ({ page }) => {
  await loginAsAdmin(page);
  await expect(page.getByLabel("グループ切替")).toBeVisible();

  const title = `e2e-delete-${Date.now()}`;
  await openPostModal(page);
  await page.locator("#post-title").fill(title);

  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/records") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "投稿する" }).click();
  expect((await responsePromise).ok()).toBeTruthy();

  const card = page.locator("li").filter({ hasText: title });
  await expect(card).toBeVisible();

  await card.getByRole("button", { name: "削除" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "削除" })
    .click();
  await expect(card).toHaveCount(0);
});

test("ログアウト後は /login に戻る。失敗時はログイン状態を維持して再試行できる", async ({
  page,
}) => {
  await loginAsAdmin(page);
  let failLogout = true;
  await page.route("**/api/auth/logout", async (route) => {
    if (failLogout) {
      failLogout = false;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "internal_error" }),
      });
      return;
    }
    await route.continue();
  });

  await page.getByLabel("プロフィールメニュー").click();
  await page.getByRole("menuitem", { name: "ログアウト" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "ログアウト" })
    .click();

  const failureDialog = page.getByRole("alertdialog", {
    name: "ログアウトに失敗しました",
  });
  await expect(failureDialog).toBeVisible();
  await expect(page).not.toHaveURL(/\/login/);
  await failureDialog.getByRole("button", { name: "再試行" }).click();
  await expect(page).toHaveURL(/\/login/);
});

test("ADMIN は通知管理でき、USER は 403", async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByLabel("プロフィールメニュー").click();
  await expect(
    page.getByRole("menuitem", { name: "グループユーザー管理" }),
  ).toBeVisible();
  await page.getByRole("menuitem", { name: "通知管理" }).click();
  await expect(page.getByRole("heading", { name: "通知管理" })).toBeVisible();

  const title = `e2e-notice-${Date.now()}`;
  const linkUrl = "https://example.com/e2e-notice";
  const linkLabel = "e2eリンク";
  await page.locator("#admin-notification-title").fill(title);
  await page
    .locator("#admin-notification-body")
    .fill(`e2e 本文 [${linkLabel}](${linkUrl})`);

  const createPromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/admin/notifications") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "追加" }).click();
  expect(
    (await createPromise).ok(),
    "POST /api/admin/notifications failed",
  ).toBeTruthy();
  await expect(page.getByText(title)).toBeVisible();

  await page.getByLabel("プロフィールメニュー").click();
  await page.getByRole("menuitem", { name: "ログアウト" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "ログアウト" })
    .click();
  await expect(page).toHaveURL(/\/login/);

  await loginAsUser(page);
  await page.getByRole("button", { name: /通知/ }).click();
  const notice = page.locator("li").filter({ hasText: title });
  const noticeLink = notice.getByRole("link", { name: linkLabel });
  await expect(noticeLink).toBeVisible();
  await expect(noticeLink).toHaveAttribute("href", linkUrl);
  await expect(noticeLink).toHaveAttribute("target", "_blank");
  await expect(noticeLink).toHaveAttribute("rel", "noopener noreferrer");
  await page.keyboard.press("Escape");

  await page.getByLabel("プロフィールメニュー").click();
  await expect(
    page.getByRole("menuitem", { name: "マイページ" }),
  ).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "通知管理" })).toHaveCount(0);
  await expect(
    page.getByRole("menuitem", { name: "グループユーザー管理" }),
  ).toHaveCount(0);

  await page.goto("/admin/notifications");
  await expect(
    page.getByRole("heading", { name: "アクセスできません" }),
  ).toBeVisible();

  const forbidden = await page.request.get("/api/admin/notifications", {
    headers: currentClientApiVersionHeaders(),
  });
  expect(forbidden.status()).toBe(403);
  expect(await forbidden.json()).toEqual({ error: "forbidden" });

  await page.goto("/admin/groups");
  await expect(
    page.getByRole("heading", { name: "アクセスできません" }),
  ).toBeVisible();

  const forbiddenGroups = await page.request.get("/api/admin/groups", {
    headers: currentClientApiVersionHeaders(),
  });
  expect(forbiddenGroups.status()).toBe(403);
  expect(await forbiddenGroups.json()).toEqual({ error: "forbidden" });
});
