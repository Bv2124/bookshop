import { describe, expect, it } from "vitest";
import { buildCsp, originOf, securityHeaders } from "../securityHeaders.mjs";

describe("originOf", () => {
  it("reduces a URL to its origin", () => {
    expect(originOf("https://cdn.example.com/media/x.png?y=1")).toBe("https://cdn.example.com");
    expect(originOf("http://127.0.0.1:8000")).toBe("http://127.0.0.1:8000");
  });
  it("rejects empty, malformed and non-http values", () => {
    expect(originOf("")).toBeNull();
    expect(originOf(undefined)).toBeNull();
    expect(originOf("not a url")).toBeNull();
    expect(originOf("javascript:alert(1)")).toBeNull();
  });
});

describe("buildCsp", () => {
  const csp = buildCsp({ extraOrigins: ["https://api.vaasi.app/v1", "https://api.vaasi.app", undefined, "bad"] });
  const directive = (name: string) =>
    csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

  it("locks down framing, plugins, base and forms", () => {
    expect(directive("frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive("object-src")).toBe("object-src 'none'");
    expect(directive("base-uri")).toBe("base-uri 'self'");
    expect(directive("form-action")).toBe("form-action 'self'");
    expect(directive("default-src")).toBe("default-src 'self'");
  });
  it("does not allow eval", () => {
    expect(csp).not.toContain("unsafe-eval");
  });
  it("lets Google sign-in load its script, styles, frame and API", () => {
    expect(directive("script-src")).toContain("https://accounts.google.com/gsi/client");
    expect(directive("style-src")).toContain("https://accounts.google.com/gsi/style");
    expect(directive("frame-src")).toContain("https://accounts.google.com/gsi/");
    expect(directive("connect-src")).toContain("https://accounts.google.com/gsi/");
  });

  it("lets Razorpay, YouTube and Vimeo load", () => {
    expect(directive("script-src")).toContain("https://checkout.razorpay.com");
    expect(directive("frame-src")).toContain("https://checkout.razorpay.com");
    expect(directive("frame-src")).toContain("https://www.youtube-nocookie.com");
    expect(directive("frame-src")).toContain("https://player.vimeo.com");
    expect(directive("connect-src")).toContain("https://lumberjack.razorpay.com");
  });
  it("allows workers and blob media for pdf.js and offline copies", () => {
    expect(directive("worker-src")).toBe("worker-src 'self' blob:");
    expect(directive("media-src")).toContain("blob:");
    expect(directive("img-src")).toContain("blob:");
  });
  it("adds each backend origin once to connect/img/media", () => {
    for (const name of ["connect-src", "img-src", "media-src"]) {
      const parts = directive(name).split(" ");
      expect(parts.filter((p) => p === "https://api.vaasi.app")).toHaveLength(1);
    }
    expect(csp).not.toContain("bad");
  });
});

describe("securityHeaders", () => {
  const names = (h: { key: string }[]) => h.map((x) => x.key);
  it("always sends the baseline headers", () => {
    const h = securityHeaders({ production: false });
    expect(names(h)).toEqual(
      expect.arrayContaining([
        "X-Content-Type-Options",
        "Referrer-Policy",
        "Permissions-Policy",
        "X-Frame-Options",
      ])
    );
    expect(h.find((x) => x.key === "X-Frame-Options")?.value).toBe("DENY");
  });
  it("adds CSP and HSTS only in production", () => {
    expect(names(securityHeaders({ production: false }))).not.toContain("Content-Security-Policy");
    expect(names(securityHeaders({ production: false }))).not.toContain("Strict-Transport-Security");
    const prod = securityHeaders({ production: true });
    expect(names(prod)).toContain("Content-Security-Policy");
    expect(prod.find((x) => x.key === "Strict-Transport-Security")?.value).toBe("max-age=31536000");
  });
  it("turns camera, microphone and geolocation off", () => {
    const v = securityHeaders({ production: false }).find((x) => x.key === "Permissions-Policy")!.value;
    expect(v).toContain("camera=()");
    expect(v).toContain("microphone=()");
    expect(v).toContain("geolocation=()");
    expect(v).toContain("payment=(self)");
  });
});
