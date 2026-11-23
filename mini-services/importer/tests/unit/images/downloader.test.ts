import { afterEach, describe, expect, it } from "vitest";
import { downloadImage, assertSafeHttpUrl, createSafeLookup, ImageDownloadError } from "../../../src/lib/images/downloader";
import { generateImages } from "../../helpers/image-gen";
import { MockServer } from "../../helpers/mock-server";

describe("downloadImage (mock-сервер, private hosts разрешены для локального теста)", () => {
  it("image/jpeg и image/png → буфер с валидной подписью и контент-типом", async () => {
    const server = await MockServer.start();
    const images = await generateImages();
    server.respond(`/jpeg`, { body: images.jpeg, headers: { "content-type": "image/jpeg" } });
    server.respond(`/png`, { body: images.png, headers: { "content-type": "image/png" } });

    const jpeg = await downloadImage(`${server.url}/jpeg`, { referer: "https://src.example", allowPrivateHosts: true });
    expect(jpeg.contentType).toBe("image/jpeg");
    expect(jpeg.buffer.equals(images.jpeg)).toBe(true);

    const png = await downloadImage(`${server.url}/png`, { referer: "https://src.example", allowPrivateHosts: true });
    expect(png.buffer.equals(images.png)).toBe(true);

    await server.close();
  });

  it.each([
    ["без CT и без магии", {}, "missing_content_type_invalid_body"],
    ["text/html", { "content-type": "text/html" }, "non_image_content_type"],
    ["application/octet-stream с HTML-телом", { "content-type": "application/octet-stream" }, "blocked_html"],
    ["image/svg+xml", { "content-type": "image/svg+xml" }, "non_image_content_type"],
  ])("%s → reason %s", async (_name, headers, expectedReason) => {
    const server = await MockServer.start();
    const images = await generateImages();
    const body =
      expectedReason === "missing_content_type_invalid_body"
        ? Buffer.from("просто мусор")
        : expectedReason === "blocked_html"
          ? images.html
          : images.jpeg;
    server.respond("/bad", { status: 200, body, headers });

    let error: unknown;
    try {
      await downloadImage(`${server.url}/bad`, { referer: "https://src.example", allowPrivateHosts: true });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ImageDownloadError);
    expect((error as ImageDownloadError).reason).toBe(expectedReason);
    await server.close();
  });

  it("octet-stream с JPEG → принято (магические байты)", async () => {
    const server = await MockServer.start();
    const { jpeg } = await generateImages();
    server.respond("/octet-jpeg", { body: jpeg, headers: { "content-type": "application/octet-stream" } });
    const downloaded = await downloadImage(`${server.url}/octet-jpeg`, {
      referer: "https://src.example",
      allowPrivateHosts: true,
    });
    expect(downloaded.buffer.equals(jpeg)).toBe(true);
    await server.close();
  });

  it("404 → http_404", async () => {
    const server = await MockServer.start();
    server.respond("/missing", { status: 404, body: "no", headers: { "content-type": "text/plain" } });
    const error = await downloadImage(`${server.url}/missing`, {
      referer: "https://src.example",
      allowPrivateHosts: true,
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ImageDownloadError);
    expect((error as ImageDownloadError).reason).toBe("http_404");
    await server.close();
  });

  it("302 → /img — цепочка редиректов работает", async () => {
    const server = await MockServer.start();
    const images = await generateImages();
    server.respond("/r1", { status: 302, headers: { location: `${server.url}/r2` } });
    server.respond("/r2", { status: 302, headers: { location: `${server.url}/img` } });
    server.respond("/img", { body: images.jpeg, headers: { "content-type": "image/jpeg" } });

    const downloaded = await downloadImage(`${server.url}/r1`, {
      referer: "https://src.example",
      allowPrivateHosts: true,
    });
    expect(downloaded.finalUrl).toBe(`${server.url}/img`);
    await server.close();
  });

  it("302 → приватный адрес (allowed local test) → попытка соединения падает", async () => {
    const server = await MockServer.start();
    server.respond("/redir", { status: 302, headers: { location: "http://169.254.169.254/latest" } });
    const error = await downloadImage(`${server.url}/redir`, {
      referer: "https://src.example",
      allowPrivateHosts: true,
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(Error);
    await server.close();
  });
});

describe("assertSafeHttpUrl", () => {
  it.each([
    ["http://169.254.169.254/latest/meta-data", "ssrf_blocked"],
    ["http://10.0.0.1/x", "ssrf_blocked"],
    ["http://192.168.1.1/x", "ssrf_blocked"],
    ["http://172.16.0.1/x", "ssrf_blocked"],
    ["http://0.0.0.0/x", "ssrf_blocked"],
    ["http://2130706433/x", "ssrf_blocked"], // decimal 127.0.0.1
    ["http://0x7f000001/x", "ssrf_blocked"], // hex 127.0.0.1
    ["http://0177.0.0.1/x", "ssrf_blocked"], // octal 127.0.0.1
    ["http://[::1]/x", "ssrf_blocked"],
    ["http://[fd00::1]/x", "ssrf_blocked"],
    ["http://[::ffff:127.0.0.1]/x", "ssrf_blocked"],
    ["http://[::ffff:169.254.169.254]/x", "ssrf_blocked"],
    ["http://localhost/x", "ssrf_blocked"],
  ])("%s → reason %s", (url, reason) => {
    const error = (() => {
      try {
        return assertSafeHttpUrl(url, false);
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(ImageDownloadError);
    expect((error as ImageDownloadError).reason).toBe(reason);
  });

  it("публичный https уходит", () => {
    expect(assertSafeHttpUrl("https://example.com/x.jpg", false).toString()).toBe("https://example.com/x.jpg");
  });

  it("ftp:, javascript:, mailto:, не-URL → unsupported_protocol/invalid_url", () => {
    for (const [url, reason] of [
      ["ftp://example.com/x", "unsupported_protocol"],
      ["javascript:alert(1)", "unsupported_protocol"],
      ["mailto:a@b.c", "unsupported_protocol"],
      ["not-a-url", "invalid_url"],
    ] as const) {
      let error: unknown;
      try {
        assertSafeHttpUrl(url, false);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ImageDownloadError);
      expect((error as ImageDownloadError).reason).toBe(reason);
    }
  });

  it("URL с учётными данными → invalid_url", () => {
    let error: unknown;
    try {
      assertSafeHttpUrl("http://user:pass@example.com/x", false);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ImageDownloadError);
    expect((error as ImageDownloadError).reason).toBe("invalid_url");
  });

  it("IMAGE_ALLOW_PRIVATE_HOSTS=true разрешает локальный сервер", () => {
    expect(assertSafeHttpUrl("http://127.0.0.1:8080/x", true).toString()).toBe("http://127.0.0.1:8080/x");
    expect(assertSafeHttpUrl("http://localhost:8080/x", true).toString()).toBe("http://localhost:8080/x");
  });
});

describe("createSafeLookup (DNS-приватные хосты)", () => {
  it("hostname на приватном адресе → IMAGE_SSRF_BLOCKED", async () => {
    const resolver = async () => [{ address: "10.0.0.9", family: 4 }];
    const lookup = createSafeLookup(false, resolver);
    const error = await new Promise<Error | null>((resolve) => {
      lookup("intranet.example", { all: true, family: 0 }, (err) => resolve(err as Error | null));
    });
    expect(String(error?.message ?? error)).toMatch(/IMAGE_SSRF_BLOCKED/);
  });

  it("hostname на публичном адресе — отдаёт адрес", async () => {
    const resolver = async () => [{ address: "93.184.216.34", family: 4 }];
    const lookup = createSafeLookup(false, resolver);
    const address = await new Promise<string | null>((resolve) => {
      lookup("example.com", { all: false, family: 0 }, (err, addr) => resolve(err ? null : String(addr)));
    });
    expect(address).toBe("93.184.216.34");
  });

  it("DNS без адресов → dns_error", async () => {
    const resolver = async () => [];
    const lookup = createSafeLookup(false, resolver);
    const error = await new Promise<Error | null>((resolve) => {
      lookup("empty.example", { all: true, family: 0 }, (err) => resolve(err as Error | null));
    });
    expect(String(error?.message ?? error)).toMatch(/DNS/);
  });
});

describe("downloadImage — скачивание с заголовками (мок-сервер)", () => {
  it("jpeg → буфер, User-Agent и Referer присутствуют", async () => {
    const { jpeg } = await generateImages();
    const server = await MockServer.start();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const result = await downloadImage(`${server.url}/jpeg`, {
      referer: "https://shop.example/p",
      allowPrivateHosts: true,
    });
    expect(result.buffer.equals(jpeg)).toBe(true);
    expect(result.contentType).toBe("image/jpeg");
    expect(result.finalUrl).toBe(`${server.url}/jpeg`);

    const request = server.requests[0];
    expect(request.headers["user-agent"]).toMatch(/^Mozilla\/5\.0/);
    expect(request.headers["referer"]).toBe("https://shop.example/p");
    expect(request.headers["accept"]).toBe("image/*");
    await server.close();
  });

  it("webp без Content-Type (nginx YouLoveIt) + магические байты → ok", async () => {
    const { webp } = await generateImages();
    const server = await MockServer.start();
    server.respond("/webp-no-type", { body: webp });

    const result = await downloadImage(`${server.url}/webp-no-type`, {
      referer: "https://source.example",
      allowPrivateHosts: true,
    });
    expect(result.buffer.equals(webp)).toBe(true);
    await server.close();
  });
});
