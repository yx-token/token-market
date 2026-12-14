package httpapi

import (
	"net"
	"net/http"
	"os"
	"strings"
)

// 默认助手推广子域；可用环境变量 TM_HELPER_HOSTS 覆盖（逗号分隔，不含端口）。
const defaultHelperHosts = "helper.idlicat.com"

func helperHostAllowlist() map[string]struct{} {
	out := map[string]struct{}{}
	raw := strings.TrimSpace(os.Getenv("TM_HELPER_HOSTS"))
	if raw == "" {
		raw = defaultHelperHosts
	}
	for _, part := range strings.Split(raw, ",") {
		h := normalizeHelperHost(part)
		if h != "" {
			out[h] = struct{}{}
		}
	}
	return out
}

func normalizeHelperHost(host string) string {
	host = strings.ToLower(strings.TrimSpace(host))
	if host == "" {
		return ""
	}
	host = strings.TrimPrefix(host, "https://")
	host = strings.TrimPrefix(host, "http://")
	if i := strings.IndexAny(host, "/?"); i >= 0 {
		host = host[:i]
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	return strings.TrimSuffix(host, ".")
}

func requestHost(r *http.Request) string {
	if r == nil {
		return ""
	}
	if v := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Host"), ",")[0]); v != "" {
		return normalizeHelperHost(v)
	}
	return normalizeHelperHost(r.Host)
}

// isHelperPromoHost 判断是否助手推广子域（访问 / 应落到产品页）。
func isHelperPromoHost(r *http.Request) bool {
	host := requestHost(r)
	if host == "" {
		return false
	}
	_, ok := helperHostAllowlist()[host]
	return ok
}

// spaWithHelperHost 在助手子域把「/」重定向到「/helper」，保留查询串。
func spaWithHelperHost(dir string) http.Handler {
	inner := spaHandler(dir)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isHelperPromoHost(r) {
			p := r.URL.Path
			if p == "" || p == "/" {
				target := "/helper"
				if q := r.URL.RawQuery; q != "" {
					target += "?" + q
				}
				http.Redirect(w, r, target, http.StatusFound)
				return
			}
		}
		inner.ServeHTTP(w, r)
	})
}
