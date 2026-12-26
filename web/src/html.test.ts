import { afterEach, describe, expect, it, vi } from "vitest";

import { embedded, htmlOf, linkTo, pasted } from "@app/html";

afterEach(() => vi.unstubAllGlobals());

it("holds plain text a line a block, quotes as quotes and spaces as they are", () => {
  expect(htmlOf("")).toBe("");
  expect(htmlOf("a  <b>\n\n> one\n> > two\nc\n")).toBe(
    "<div>a&nbsp; &lt;b&gt;</div><div><br></div>" +
      '<blockquote type="cite"><div>one</div><blockquote type="cite"><div>two</div></blockquote></blockquote>' +
      "<div>c</div>",
  );
});

describe("what is pasted", () => {
  it("keeps its structure, and nothing that runs, loads or dresses it", () => {
    expect(
      pasted(
        '<style>p{color:red}</style><p class="x" style="color:red" onclick="x()">Hi <b>there</b></p>' +
          '<script>x()</script><a href="https://example.com/" onclick="x()">site</a><a href="javascript:x()">bad</a>' +
          '<img src="https://example.com/pixel.png"><img src="data:image/png;base64,cG5n" onerror="x()">' +
          '<table><tr><td colspan="2" bgcolor="red">1</td></tr></table>',
      ),
    ).toBe(
      '<p>Hi <b>there</b></p><a href="https://example.com/">site</a>bad' +
        '<img src="data:image/png;base64,cG5n">' +
        '<table><tbody><tr><td colspan="2">1</td></tr></tbody></table>',
    );
  });

  // Google Docs says bold by style, inside a <b> that is not.
  it("reads formatting said by style", () => {
    expect(
      pasted(
        '<b style="font-weight:normal"><span style="font-weight:700">Bold</span> <span style="font-style:italic">slanted</span></b>',
      ),
    ).toBe("<b>Bold</b> <i>slanted</i>");
  });
});

it("reads where a link goes as it is typed", () => {
  expect(
    ["example.com/a", "kim@example.com", "http://a.b", " "].map(linkTo),
  ).toEqual([
    "https://example.com/a",
    "mailto:kim@example.com",
    "http://a.b",
    "",
  ]);
});

it("puts the images a message quotes in it, each fetched once", async () => {
  const get = vi.fn(async () => ({
    ok: true,
    blob: async () => new Blob(["png"], { type: "image/png" }),
  }));
  vi.stubGlobal("fetch", get);
  const html =
    '<img src="/api/email-configs/ec/mailboxes/mb/messages/m/parts/2"><img src="/api/proxy?u=a">';
  const want =
    '<img src="data:image/png;base64,cG5n"><img src="/api/proxy?u=a">';
  expect(await embedded(html)).toBe(want);
  expect(await embedded(html)).toBe(want);
  expect(get).toHaveBeenCalledTimes(1);

  vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
  await expect(
    embedded('<img src="/api/email-configs/ec/gone">'),
  ).rejects.toThrow(/could not be read/);
});
