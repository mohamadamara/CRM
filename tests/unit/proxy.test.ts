import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const req = (path: string, cookie?: string) =>
  new NextRequest(new URL(path, "http://localhost:3000"), { headers: cookie ? { cookie } : {} });

describe("route protection", () => {
  it("redirects signed-out visitors from app pages to sign-in, keeping where they wanted to go", () => {
    const res = proxy(req("/customers?q=dana"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fcustomers%3Fq%3Ddana");
  });

  it("answers API calls without a session with 401 instead of a redirect", async () => {
    const res = proxy(req("/api/export/customers"));
    expect(res.status).toBe(401);
  });

  it("lets public pages through", () => {
    for (const p of ["/login", "/signup", "/invite/abc", "/api/cron", "/api/health"]) {
      expect(proxy(req(p)).headers.get("location")).toBeNull();
    }
  });

  it("lets requests with a session cookie through (the server still verifies the session)", () => {
    expect(proxy(req("/customers", "bos_session=whatever")).headers.get("location")).toBeNull();
  });
});
