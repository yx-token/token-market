package helperstats

import "testing"

func TestNormalizeKindAndOS(t *testing.T) {
	if got := normalizeKind("Download"); got != KindDownload {
		t.Fatalf("kind=%q", got)
	}
	if got := normalizeKind("nope"); got != "" {
		t.Fatalf("bad kind=%q", got)
	}
	if got := normalizeOS("darwin"); got != "macos" {
		t.Fatalf("os=%q", got)
	}
	if got := normalizeOS("WIN32"); got != "windows" {
		t.Fatalf("os=%q", got)
	}
	if !validVisitor("abcdefgh") {
		t.Fatal("short valid visitor rejected")
	}
	if validVisitor("bad visitor") {
		t.Fatal("invalid visitor accepted")
	}
}
