package migrations

// A draft written with formatting, as HTML; its body is then empty. See docs/sending.md.
var draftHTML = Migration{
	Name: "20261226231617_draft_html",
	Up: exec(`
ALTER TABLE drafts ADD COLUMN html TEXT NOT NULL DEFAULT '';
`),
}
