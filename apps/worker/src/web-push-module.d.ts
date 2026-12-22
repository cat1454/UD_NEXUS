// web-push 4 không kèm kiểu; chỉ khai phần đang dùng.
declare module "web-push" {
  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: {
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
      TTL: number;
      topic: string;
      urgency: "very-low" | "low" | "normal" | "high";
    },
  ): {
    endpoint: string;
    method: string;
    headers: Record<string, string | number>;
    body: Buffer;
  };
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
