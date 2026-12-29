package main

import (
	"html/template"
	"net/url"
	"path"
	"sort"
	"strings"
)

type siteConfig struct {
	Title      string
	Params     map[string]any
	Taxonomies map[string]string
}

type site struct {
	Title        string
	Params       map[string]any
	Pages        []*page
	RegularPages []*page
	Taxonomies   map[string]map[string][]*page
}

type page struct {
	Path         string
	Title        string
	Kind         string
	Section      string
	Permalink    string
	RelPermalink string
	Params       map[string]any
	Site         *site
	Content      template.HTML
	Pages        []*page
	Parent       *page
}

type input struct {
	Body    string
	Draft   *page
	Pages   []*page
	Config  siteConfig
	Layouts map[string]string
}

func (p *page) initialize(s *site) {
	p.Site = s
	p.Title, _ = p.Params["title"].(string)
	name := strings.TrimPrefix(p.Path, "content/")
	if p.Kind == "" {
		p.Kind = "page"
		if name == "_index.md" {
			p.Kind = "home"
		} else if path.Base(name) == "_index.md" {
			p.Kind = "section"
		}
		if section, _, ok := strings.Cut(name, "/"); ok {
			p.Section = section
		}
	}

	if p.Permalink == "" {
		name = strings.TrimSuffix(name, ".md")
		if path.Base(name) == "index" || path.Base(name) == "_index" {
			name = path.Dir(name)
		}
		p.Permalink = "https://preview.invalid" + path.Clean("/"+name)
		if !strings.HasSuffix(p.Permalink, "/") {
			p.Permalink += "/"
		}
	}
	if u, err := url.Parse(p.Permalink); err == nil {
		p.RelPermalink = u.EscapedPath()
	}
}

func addTerms(index map[string][]*page, p *page, value any) {
	switch term := value.(type) {
	case string:
		key := strings.ToLower(term)
		index[key] = append(index[key], p)
	case []any:
		for _, item := range term {
			addTerms(index, p, item)
		}
	}
}

func (in *input) buildSite() *site {
	s := &site{Title: in.Config.Title, Params: in.Config.Params, Taxonomies: map[string]map[string][]*page{}}
	for _, plural := range in.Config.Taxonomies {
		s.Taxonomies[plural] = map[string][]*page{}
	}
	sections := map[string]*page{}
	for _, p := range in.Pages {
		if p.Path == in.Draft.Path {
			in.Draft.Section = p.Section
			in.Draft.Kind = p.Kind
			in.Draft.Permalink = p.Permalink
			continue
		}
		s.Pages = append(s.Pages, p)
	}

	s.Pages = append(s.Pages, in.Draft)
	for _, p := range s.Pages {
		p.initialize(s)
		if p.Kind == "page" {
			s.RegularPages = append(s.RegularPages, p)
			for plural, index := range s.Taxonomies {
				addTerms(index, p, p.Params[plural])
			}
		} else {
			sections[path.Dir(p.Path)] = p
		}
	}

	sort.SliceStable(s.RegularPages, func(i, j int) bool { return s.RegularPages[i].Title < s.RegularPages[j].Title })
	for _, p := range s.Pages {
		dir := path.Dir(p.Path)
		if p.Kind != "page" {
			dir = path.Dir(dir)
		}
		for dir != "." && dir != "/" {
			if parent := sections[dir]; parent != nil {
				p.Parent = parent
				parent.Pages = append(parent.Pages, p)
				break
			}
			dir = path.Dir(dir)
		}
	}
	return s
}
