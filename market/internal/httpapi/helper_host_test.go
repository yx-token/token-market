package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestHelperPromoHostRedirect(t *testing.T) {
	t.Setenv("TM_HELPER_HOSTS", "helper.idlicat.com, helper.example.test")
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>app</html>"), 0o644)
	h := spaWithHelperHost(dir)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/?ch=v2ex", nil)
	req.Host = "helper.idlicat.com"
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/helper?ch=v2ex" {
		t.Fatalf("helper host / => %d %s", rec.Code, rec.Header().Get("Location"))
	}

	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("X-Forwarded-Host", "helper.example.test")
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/helper" {
		t.Fatalf("forwarded host / => %d %s", rec.Code, rec.Header().Get("Location"))
	}

	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/", nil)
	req.Host = "idlicat.com"
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("main host / should stay SPA: %d", rec.Code)
	}

	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/helper", nil)
	req.Host = "helper.idlicat.com"
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("/helper on helper host should serve SPA: %d", rec.Code)
	}
}

func TestNormalizeHelperHost(t *testing.T) {
	if got := normalizeHelperHost("https://Helper.Idlicat.com/"); got != "helper.idlicat.com" {
		t.Fatalf("got %q", got)
	}
	if got := normalizeHelperHost("helper.idlicat.com:443"); got != "helper.idlicat.com" {
		t.Fatalf("got %q", got)
	}
}
