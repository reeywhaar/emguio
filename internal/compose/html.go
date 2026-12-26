package compose

import (
	"encoding/base64"
	"fmt"
	"mime"
	"strconv"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// written is HTML somebody wrote, as the parts of a message.
type written struct {
	text string
	// html is empty where the text says all of it.
	html   string
	images []image
}

// image is one the HTML shows, sent with it: most clients show no image written into the HTML
// itself.
type image struct {
	Attachment
	cid string
}

// quoted is how a quoted message is set off in clients that do not know it by its type.
const quoted = "margin:0 0 0 0.8em;padding-left:0.8em;border-left:2px solid #cccccc"

// parts makes HTML as written into a message's parts, its images named after id.
func parts(in, id string) (*written, error) {
	body := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	nodes, err := html.ParseFragment(strings.NewReader(in), body)
	if err != nil {
		return nil, fmt.Errorf("compose: %w", err)
	}
	for _, n := range nodes {
		body.AppendChild(n)
	}
	out := &written{text: plain(body)}
	if !formatted(body) {
		return out, nil
	}

	names := map[string]string{}
	for n := range body.Descendants() {
		switch n.DataAtom {
		case atom.Blockquote:
			if attr(n, "type") == "cite" && attr(n, "style") == "" {
				n.Attr = append(n.Attr, html.Attribute{Key: "style", Val: quoted})
			}
		case atom.Img:
			src := attr(n, "src")
			kind, data, ok := embedded(src)
			if !ok {
				continue
			}
			if names[src] == "" {
				name := "image" + strconv.Itoa(len(out.images)+1)
				names[src] = name + "." + strings.Trim(id, "<>")
				out.images = append(out.images, image{
					Attachment: Attachment{Name: name + extension(kind), Type: kind, Data: data},
					cid:        names[src],
				})
			}
			for i := range n.Attr {
				if n.Attr[i].Key == "src" {
					n.Attr[i].Val = "cid:" + names[src]
				}
			}
		}
	}
	var page strings.Builder
	page.WriteString(`<!doctype html><html><head><meta charset="utf-8"></head>`)
	if err := html.Render(&page, body); err != nil {
		return nil, fmt.Errorf("compose: %w", err)
	}
	page.WriteString("</html>\n")
	out.html = page.String()
	return out, nil
}

// embedded is the image a data: address holds.
func embedded(src string) (kind string, data []byte, ok bool) {
	head, body, ok := strings.Cut(strings.TrimPrefix(src, "data:"), ";base64,")
	if !ok || !strings.HasPrefix(src, "data:image/") {
		return "", nil, false
	}
	data, err := base64.StdEncoding.DecodeString(body)
	return head, data, err == nil
}

func extension(kind string) string {
	if kind == "image/jpeg" {
		return ".jpg"
	}
	if known, _ := mime.ExtensionsByType(kind); len(known) > 0 {
		return known[0]
	}
	return ""
}

// formatted is whether anything in n would be lost as plain text: more than lines, quotes, and
// links that say where they go.
func formatted(n *html.Node) bool {
	for d := range n.Descendants() {
		if d.Type != html.ElementNode {
			continue
		}
		switch d.DataAtom {
		case atom.Blockquote:
		case atom.Div, atom.P, atom.Br, atom.Span:
			if len(d.Attr) > 0 {
				return true
			}
		case atom.A:
			if !says(d) {
				return true
			}
		default:
			return true
		}
	}
	return false
}

// says is whether a link's words are where it goes.
func says(a *html.Node) bool {
	bare := func(s string) string {
		for _, scheme := range []string{"https://", "http://", "mailto:"} {
			s = strings.TrimPrefix(s, scheme)
		}
		return strings.TrimSuffix(strings.TrimSpace(s), "/")
	}
	return bare(words(a)) == bare(attr(a, "href"))
}

func words(n *html.Node) string {
	var out strings.Builder
	for d := range n.Descendants() {
		if d.Type == html.TextNode {
			out.WriteString(d.Data)
		}
	}
	return out.String()
}

func attr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

// plain is n as plain text: its blocks and breaks as lines, quotes under ">", items under "-" or
// their number, and a link's address after its words.
func plain(n *html.Node) string {
	var t lines
	t.children(n)
	t.end()
	if len(t.done) == 0 {
		return ""
	}
	return strings.Join(t.done, "\n") + "\n"
}

// lines is text being laid out.
type lines struct {
	done []string
	now  strings.Builder
	// apart is a blank line owed before the next one, as between paragraphs.
	apart bool
}

func (t *lines) push(line string) {
	if t.apart && line != "" && len(t.done) > 0 && t.done[len(t.done)-1] != "" {
		t.done = append(t.done, "")
	}
	t.apart = false
	t.done = append(t.done, line)
}

// unseen are characters that take no room, which newsletters pad their previews with.
var unseen = strings.NewReplacer("\u00a0", " ", "\u200b", "", "\u200c", "", "\ufeff", "", "\u034f", "", "\u00ad", "")

func (t *lines) take() string {
	line := strings.TrimRight(unseen.Replace(strings.TrimRight(t.now.String(), " ")), " ")
	t.now.Reset()
	return line
}

// end closes the line under way, if it says anything.
func (t *lines) end() {
	if line := t.take(); line != "" {
		t.push(line)
	}
}

func (t *lines) block(n *html.Node) {
	t.end()
	t.children(n)
	t.end()
}

// under lays n out on its own, each line behind first or, after the first, rest.
func (t *lines) under(n *html.Node, first, rest string) {
	t.end()
	var in lines
	in.children(n)
	in.end()
	for i, line := range in.done {
		lead := rest
		if i == 0 {
			lead = first
		}
		t.push(strings.TrimRight(lead+line, " "))
	}
}

func (t *lines) children(n *html.Node) {
	number := 1
	for c := range n.ChildNodes() {
		switch c.Type {
		case html.TextNode:
			t.words(c.Data)
			continue
		case html.ElementNode:
		default:
			continue
		}
		switch c.DataAtom {
		case atom.Style, atom.Script, atom.Head, atom.Title, atom.Template:
		case atom.Br:
			t.push(t.take())
		case atom.Hr:
			t.end()
			t.push("---")
		case atom.P, atom.H1, atom.H2, atom.H3, atom.H4, atom.H5, atom.H6:
			t.end()
			t.apart = true
			t.block(c)
			t.apart = true
		case atom.Blockquote:
			t.under(c, "> ", "> ")
		case atom.Li:
			lead := "- "
			if n.DataAtom == atom.Ol {
				lead = strconv.Itoa(number) + ". "
				number++
			}
			t.under(c, lead, strings.Repeat(" ", len(lead)))
		case atom.Pre:
			t.end()
			for line := range strings.SplitSeq(strings.TrimRight(words(c), "\n"), "\n") {
				t.push(line)
			}
		case atom.Td, atom.Th:
			t.words(" ")
			t.children(c)
		case atom.Img:
			t.words(attr(c, "alt"))
		case atom.A:
			t.children(c)
			if href := attr(c, "href"); href != "" && !says(c) && strings.TrimSpace(words(c)) != "" {
				t.now.WriteString(" <" + strings.TrimPrefix(href, "mailto:") + ">")
			}
		case atom.Div, atom.Ul, atom.Ol, atom.Table, atom.Tbody, atom.Thead, atom.Tfoot, atom.Tr,
			atom.Center, atom.Section, atom.Article, atom.Header, atom.Footer, atom.Dl, atom.Dt, atom.Dd:
			t.block(c)
		default:
			t.children(c)
		}
	}
}

// words adds s to the line, its white space as HTML has it: any run of it one space, and none at
// a line's start.
func (t *lines) words(s string) {
	for i, r := range s {
		if !strings.ContainsRune(" \t\r\n\f", r) {
			t.now.WriteRune(r)
			continue
		}
		if i > 0 && strings.ContainsRune(" \t\r\n\f", rune(s[i-1])) {
			continue
		}
		if so := t.now.String(); so != "" && !strings.HasSuffix(so, " ") {
			t.now.WriteByte(' ')
		}
	}
}
