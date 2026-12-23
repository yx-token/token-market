package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yx-token/token-market/market/internal/account"
	"github.com/yx-token/token-market/market/internal/platform/auth"
	"github.com/yx-token/token-market/market/internal/platform/httpx"
	"github.com/yx-token/token-market/market/internal/testutil"
)

func TestEngineAdminKeySessionOK(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/admin/auth/session" || r.Header.Get("x-api-key") != "admin-key" {
			http.Error(w, "nope", http.StatusUnauthorized)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"code": 0,
			"data": map[string]any{"access_token": "fast-token", "expires_in": 3600},
		})
	}))
	t.Cleanup(upstream.Close)

	s := &Server{EngineProxyURL: upstream.URL, EngineAdminKey: "admin-key"}
	rec := httptest.NewRecorder()
	if err := s.engineAdminKeySession(rec, httptest.NewRequest(http.MethodPost, "/", nil), "a@b.c"); err != nil {
		t.Fatal(err)
	}
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "fast-token") {
		t.Fatalf("code=%d body=%s", rec.Code, rec.Body.String())
	}
}

func TestEngineSessionPrefersAdminKeyOverPassword(t *testing.T) {
	var hits []string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits = append(hits, r.URL.Path)
		switch r.URL.Path {
		case "/api/v1/admin/auth/session":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"access_token": "fast-token", "expires_in": 3600},
			})
		case "/api/v1/auth/login":
			t.Fatal("password login must not run when admin session succeeds")
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(upstream.Close)

	_, pool := testutil.NewDatabase(t)
	issuer, err := auth.NewIssuer(strings.Repeat("k", 32), time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	accounts := account.NewService(pool, nil, issuer)
	u, err := accounts.CreateUserByAdmin(context.Background(), "admin@example.com", "password-long-enough")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(), `UPDATE users SET is_admin = true WHERE id = $1`, u.ID); err != nil {
		t.Fatal(err)
	}
	tok, _, err := issuer.Issue(auth.Claims{UserID: u.ID, IsAdmin: true})
	if err != nil {
		t.Fatal(err)
	}

	s := &Server{
		Issuer:              issuer,
		Accounts:            accounts,
		EngineProxyURL:      upstream.URL,
		EngineAdminKey:      "admin-key",
		EngineLoginPassword: "should-not-use",
	}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/admin/engine/session", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	s.authenticateAdmin(httpx.Handler(s.engineSession)).ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	if len(hits) != 1 || hits[0] != "/api/v1/admin/auth/session" {
		t.Fatalf("hits=%v", hits)
	}
	body, _ := io.ReadAll(rec.Body)
	if !strings.Contains(string(body), "fast-token") {
		t.Fatalf("body=%s", body)
	}
}

func TestEngineSessionFallsBackToPasswordWhenAdminSessionFails(t *testing.T) {
	var hits []string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits = append(hits, r.URL.Path)
		switch r.URL.Path {
		case "/api/v1/admin/auth/session":
			http.Error(w, "missing", http.StatusNotFound)
		case "/api/v1/auth/login":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"access_token": "pwd-token", "expires_in": 3600},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(upstream.Close)

	_, pool := testutil.NewDatabase(t)
	issuer, err := auth.NewIssuer(strings.Repeat("k", 32), time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	accounts := account.NewService(pool, nil, issuer)
	u, err := accounts.CreateUserByAdmin(context.Background(), "admin2@example.com", "password-long-enough")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(), `UPDATE users SET is_admin = true WHERE id = $1`, u.ID); err != nil {
		t.Fatal(err)
	}
	tok, _, err := issuer.Issue(auth.Claims{UserID: u.ID, IsAdmin: true})
	if err != nil {
		t.Fatal(err)
	}

	s := &Server{
		Issuer:              issuer,
		Accounts:            accounts,
		EngineProxyURL:      upstream.URL,
		EngineAdminKey:      "admin-key",
		EngineLoginPassword: "bootstrap",
	}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/admin/engine/session", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	s.authenticateAdmin(httpx.Handler(s.engineSession)).ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	if len(hits) != 2 || hits[0] != "/api/v1/admin/auth/session" || hits[1] != "/api/v1/auth/login" {
		t.Fatalf("hits=%v", hits)
	}
	if !strings.Contains(rec.Body.String(), "pwd-token") {
		t.Fatalf("body=%s", rec.Body.String())
	}
}
