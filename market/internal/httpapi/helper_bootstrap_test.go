package httpapi

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadHelperPublishedVersion(t *testing.T) {
	dir := t.TempDir()
	dist := filepath.Join(dir, "dist")
	if err := os.MkdirAll(dist, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dist, "helper-version.json"), []byte(`{"version":"0.1.25","name":"闲猫助手"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := readHelperPublishedVersion(dir); got != "0.1.25" {
		t.Fatalf("got %q", got)
	}
	if got := readHelperPublishedVersion(""); got != "" {
		t.Fatalf("empty dir: %q", got)
	}
}

func TestContentDispositionAttachmentUsesChineseFilename(t *testing.T) {
	got := contentDispositionAttachment(helperDownloadWindows)
	if !strings.Contains(got, `filename="xianmao-helper-windows-setup.exe"`) {
		t.Fatalf("missing ascii fallback: %s", got)
	}
	if !strings.Contains(got, "filename*=UTF-8''") {
		t.Fatalf("missing UTF-8 filename*: %s", got)
	}
	if !strings.Contains(got, "%E9%97%B2%E7%8C%AB%E5%8A%A9%E6%89%8B.exe") {
		t.Fatalf("missing percent-encoded 闲猫助手.exe: %s", got)
	}
}

func TestAsciiFilenameFallback(t *testing.T) {
	if got := asciiFilenameFallback(helperDownloadMacOS); got != helperAssetMacOS {
		t.Fatalf("macos fallback: %s", got)
	}
	if got := asciiFilenameFallback(helperDownloadWindows); got != helperAssetWindows {
		t.Fatalf("windows fallback: %s", got)
	}
}
