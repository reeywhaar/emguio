package compose

import (
	"bytes"
	"net/mail"
	"strings"
	"testing"

	"github.com/jhillyerd/enmime/v2"
)

// What is typed line by line, with a quote under it, says all it says as plain text, and goes as
// that alone.
func TestWhatHasNoFormattingGoesAsPlainText(t *testing.T) {
	for in, want := range map[string]string{
		`<div>Thanks!</div><div><br></div><div>On Friday, Alice wrote:</div><blockquote type="cite">The numbers are in.<br><blockquote type="cite">Are they?</blockquote></blockquote>`: "Thanks!\n\nOn Friday, Alice wrote:\n> The numbers are in.\n> > Are they?\n",
		`<div>See <a href="https://example.com/">https://example.com</a></div>`:                                                                                                         "See https://example.com\n",
		`<div>a&nbsp; b &lt;c&gt;</div><div><br></div><div><br></div><div>d</div>`:                                                                                                      "a  b <c>\n\n\nd\n",
		`<div><br></div>`: "\n",
	} {
		w, err := parts(in, "<1@example.com>")
		if err != nil || w.html != "" || w.text != want {
			t.Errorf("%s\n = %q, html %q, %v; want %q", in, w.text, w.html, err, want)
		}
	}
}

// Formatting has a text version that keeps its lines, items, quotes and where links go.
func TestFormattingHasATextVersion(t *testing.T) {
	for in, want := range map[string]string{
		`<div><b>Plan</b></div><ul><li>one</li><li>two<ol><li>deep</li></ol></li></ul>`: "Plan\n- one\n- two\n  1. deep\n",
		`<p>First,
		  over two lines.</p><p>Second.</p>`: "",
		`<h1>News</h1><p>Read <a href="https://example.com/a">this</a>.</p><hr>`: "News\n\nRead this <https://example.com/a>.\n\n---\n",
		`<table><tr><td>Total</td><td>€5</td></tr></table>`:                      "Total €5\n",
		`<div>Look:<img src="https://example.com/a.png" alt="a cat"></div>`:      "Look:a cat\n",
	} {
		w, err := parts(in, "<1@example.com>")
		if err != nil {
			t.Fatal(err)
		}
		if want == "" {
			if w.html != "" || w.text != "First, over two lines.\n\nSecond.\n" {
				t.Errorf("paragraphs = %q, html %q", w.text, w.html)
			}
			continue
		}
		if w.html == "" || w.text != want {
			t.Errorf("%s\n = %q, html %q; want %q", in, w.text, w.html, want)
		}
	}
}

// An image in the message goes as a part of it, once however often it is shown, beside the text
// and the HTML; what is attached comes after, where its sections say.
func TestImagesInAMessageGoWithIt(t *testing.T) {
	const pixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
	built, err := Build(Mail{
		From:        mail.Address{Address: "misha@example.com"},
		To:          []mail.Address{{Address: "robin@example.com"}},
		HTML:        `<div>Here: <img src="` + pixel + `" width="1"><img src="` + pixel + `"></div><blockquote type="cite"><b>Old</b></blockquote>`,
		Attachments: []Attachment{{Name: "a.txt", Type: "text/plain", Data: []byte("a")}},
	})
	if err != nil {
		t.Fatal(err)
	}
	env, err := enmime.ReadEnvelope(bytes.NewReader(built.Raw))
	if err != nil {
		t.Fatal(err)
	}
	if len(env.Inlines) != 1 || env.Inlines[0].FileName != "image1.gif" || len(env.Inlines[0].Content) == 0 {
		t.Fatalf("inlines = %+v", env.Inlines)
	}
	if cid := env.Inlines[0].ContentID; cid == "" || strings.Count(env.HTML, `src="cid:`+cid+`"`) != 2 || strings.Contains(env.HTML, "data:") {
		t.Errorf("cid %q in %s", cid, env.HTML)
	}
	if !strings.Contains(env.HTML, `<blockquote type="cite" style="margin:`) {
		t.Errorf("the quote is not set off: %s", env.HTML)
	}
	if !strings.HasPrefix(env.Text, "Here:") || !strings.Contains(env.Text, "> Old") {
		t.Errorf("text = %q", env.Text)
	}
	if len(env.Attachments) != 1 || env.Attachments[0].PartID != "2" || strings.Join(built.Parts, ",") != "2" {
		t.Errorf("attachments = %+v, parts %v", env.Attachments, built.Parts)
	}
}
