package main

// inventory is what the CMS needs to know about a site before anyone edits it.
type inventory struct {
	Languages []language `json:"languages"`
	Pages     []page     `json:"pages"`
}
