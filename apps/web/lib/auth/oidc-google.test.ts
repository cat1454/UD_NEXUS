import { beforeEach, describe, expect, it } from "vitest";

import { createGoogleOidcProvider } from "./oidc-google";
import { OidcCheckFailedError, type OidcProvider } from "./oidc-provider";
import { FAKE_CLIENT, createFakeGoogle, s256, type FakeGoogle } from "./testing/fake-google";

let google: FakeGoogle;
let provider: OidcProvider;

beforeEach(() => {
  google = createFakeGoogle();
  provider = createGoogleOidcProvider(FAKE_CLIENT, { fetch: google.fetch });
});

async function startLogin() {
  const request = await provider.createAuthorizationRequest();
  google.expectNonce(request.checks.nonce);
  return request;
}

function callback(state: string, code = "auth-code") {
  return new URLSearchParams({ code, state });
}

describe("createAuthorizationRequest (API-01)", () => {
  it("dựng URL tới Google với state, nonce và PKCE S256", async () => {
    const { url, checks } = await startLogin();

    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe(FAKE_CLIENT.clientId);
    expect(url.searchParams.get("redirect_uri")).toBe(FAKE_CLIENT.redirectUri);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBe(checks.state);
    expect(url.searchParams.get("nonce")).toBe(checks.nonce);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(s256(checks.codeVerifier));
    // Không bao giờ gửi code_verifier qua trình duyệt.
    expect(url.toString()).not.toContain(checks.codeVerifier);
  });

  it("mỗi lần đăng nhập sinh state, nonce, code_verifier mới", async () => {
    const first = await startLogin();
    const second = await startLogin();

    expect(second.checks.state).not.toBe(first.checks.state);
    expect(second.checks.nonce).not.toBe(first.checks.nonce);
    expect(second.checks.codeVerifier).not.toBe(first.checks.codeVerifier);
  });
});

describe("completeAuthorization (API-02)", () => {
  it("đổi code kèm code_verifier và redirect URI đã đăng ký, trả danh tính từ ID Token", async () => {
    const { checks } = await startLogin();
    google.setClaims({
      sub: "1234567890",
      email: "SV.A@VKU.UDN.VN",
      email_verified: true,
      name: "  Nguyễn Văn A ",
    });

    const identity = await provider.completeAuthorization(callback(checks.state), checks);

    expect(identity).toEqual({
      subject: "1234567890",
      email: "sv.a@vku.udn.vn",
      emailVerified: true,
      name: "Nguyễn Văn A",
    });
    expect(google.tokenRequests).toEqual([
      {
        code: "auth-code",
        codeVerifier: checks.codeVerifier,
        redirectUri: FAKE_CLIENT.redirectUri,
      },
    ]);
  });

  it("thiếu claim email_verified thì coi như chưa xác minh", async () => {
    const { checks } = await startLogin();
    google.setClaims({ email: "a@gmail.com" });

    const identity = await provider.completeAuthorization(callback(checks.state), checks);

    expect(identity.emailVerified).toBe(false);
  });

  it.each([
    ["true", true],
    ["false", false],
  ])('email_verified dạng chuỗi "%s" được hiểu là %s', async (raw, expected) => {
    const { checks } = await startLogin();
    google.setClaims({ email: "a@vku.udn.vn", email_verified: raw });

    const identity = await provider.completeAuthorization(callback(checks.state), checks);

    expect(identity.emailVerified).toBe(expected);
  });

  it("nonce trong ID Token khác nonce đã gửi thì báo OidcCheckFailedError", async () => {
    const { checks } = await startLogin();
    google.setClaims({ nonce: "nonce-cua-lan-dang-nhap-khac-aaaaaaaaaaaa" });

    await expect(provider.completeAuthorization(callback(checks.state), checks)).rejects.toThrow(
      OidcCheckFailedError,
    );
  });

  it("state trên callback khác state đã gửi thì báo OidcCheckFailedError", async () => {
    const { checks } = await startLogin();

    await expect(
      provider.completeAuthorization(callback("state-gia-mao-aaaaaaaaaaaaaaaaaaaaaaaa"), checks),
    ).rejects.toThrow(OidcCheckFailedError);
    expect(google.tokenRequests).toHaveLength(0);
  });

  it("ID Token cấp cho client khác (aud sai) thì báo OidcCheckFailedError", async () => {
    const { checks } = await startLogin();
    google.setClaims({ aud: "client-khac.apps.googleusercontent.com" });

    await expect(provider.completeAuthorization(callback(checks.state), checks)).rejects.toThrow(
      OidcCheckFailedError,
    );
  });

  it("code đã dùng hoặc sai PKCE (invalid_grant) thì báo OidcCheckFailedError", async () => {
    const { checks } = await startLogin();
    google.failNextToken(400, "invalid_grant");

    await expect(provider.completeAuthorization(callback(checks.state), checks)).rejects.toThrow(
      OidcCheckFailedError,
    );
  });

  it("Google lỗi máy chủ thì không coi là sai state (để trả 500 kèm log)", async () => {
    const { checks } = await startLogin();
    google.failNextToken(500, "server_error");

    const error = await provider
      .completeAuthorization(callback(checks.state), checks)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(OidcCheckFailedError);
  });
});

it("T-112: outbound identity requests stay on the configured provider", async () => {
  const destinations = new Set<string>();
  provider = createGoogleOidcProvider(FAKE_CLIENT, {
    fetch: (url, opts) => {
      destinations.add(new URL(url).origin);
      return google.fetch(url, opts);
    },
  });
  const { url, checks } = await startLogin();
  expect(url.toString()).not.toContain(FAKE_CLIENT.clientSecret);
  google.setClaims({
    sub: "test",
    email: "student@example.org",
    email_verified: true,
    name: "Student",
  });
  await provider.completeAuthorization(callback(checks.state), checks);
  expect(destinations).toEqual(
    new Set(["https://accounts.google.com", "https://oauth2.googleapis.com"]),
  );
});
