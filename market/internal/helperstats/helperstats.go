package helperstats

import (
	"context"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yx-token/token-market/market/internal/platform/httpx"
)

const (
	KindDownload = "download"
	KindOnline   = "online"
	KindBound    = "bound"
)

type Event struct {
	Kind      string
	OS        string
	Source    string
	VisitorID string
	UserID    *int64
	Account   string
	IP        string
	UserAgent string
	Referrer  string
}

type Summary struct {
	Downloads      int64            `json:"downloads"`
	Online         int64            `json:"online"`
	Bound          int64            `json:"bound"`
	UniqueVisitors int64            `json:"unique_visitors"`
	UniqueUsers    int64            `json:"unique_users"`
	ByOS           map[string]int64 `json:"by_os"`
}

type Row struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	OS        string    `json:"os"`
	Source    string    `json:"source"`
	VisitorID string    `json:"visitor_id"`
	UserID    *int64    `json:"user_id,omitempty"`
	Account   string    `json:"account"`
	IP        string    `json:"ip"`
	UserAgent string    `json:"user_agent"`
	Referrer  string    `json:"referrer"`
	CreatedAt time.Time `json:"created_at"`
}

type ListResult struct {
	Items []Row `json:"items"`
	Total int64 `json:"total"`
}

func normalizeOS(osName string) string {
	switch strings.ToLower(strings.TrimSpace(osName)) {
	case "macos", "darwin":
		return "macos"
	case "windows", "win", "win32":
		return "windows"
	case "linux":
		return "linux"
	default:
		return ""
	}
}

func normalizeKind(kind string) string {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case KindDownload, KindOnline, KindBound:
		return strings.ToLower(strings.TrimSpace(kind))
	default:
		return ""
	}
}

func truncate(s string, max int) string {
	s = strings.TrimSpace(s)
	if max <= 0 || utf8.RuneCountInString(s) <= max {
		return s
	}
	r := []rune(s)
	return string(r[:max])
}

func validVisitor(id string) bool {
	if id == "" {
		return true
	}
	if len(id) < 8 || len(id) > 64 {
		return false
	}
	for _, c := range id {
		ok := (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-'
		if !ok {
			return false
		}
	}
	return true
}

// Record 写入一条安装相关事件；同 visitor+kind 10 分钟内去重（无 visitor 则不去重）。
func Record(ctx context.Context, db *pgxpool.Pool, e Event) (bool, error) {
	if db == nil {
		return false, nil
	}
	kind := normalizeKind(e.Kind)
	if kind == "" {
		return false, httpx.BadRequest("HELPER_EVENT_KIND", "kind must be download, online, or bound")
	}
	visitor := strings.TrimSpace(e.VisitorID)
	if !validVisitor(visitor) {
		return false, httpx.BadRequest("HELPER_EVENT_VISITOR", "invalid visitor_id")
	}
	osName := normalizeOS(e.OS)
	source := truncate(e.Source, 64)
	account := truncate(e.Account, 320)
	ip := truncate(e.IP, 64)
	ua := truncate(e.UserAgent, 512)
	ref := truncate(e.Referrer, 512)

	tx, err := db.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if visitor != "" {
		if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, "helper:"+kind+":"+visitor); err != nil {
			return false, err
		}
		var exists bool
		if err = tx.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM helper_install_events
				WHERE visitor_id=$1 AND kind=$2 AND created_at > now() - interval '10 minutes'
			)`, visitor, kind).Scan(&exists); err != nil {
			return false, err
		}
		if exists {
			if err = tx.Commit(ctx); err != nil {
				return false, err
			}
			return false, nil
		}
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO helper_install_events (kind, os, source, visitor_id, user_id, account, ip, user_agent, referrer)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		kind, osName, source, visitor, e.UserID, account, ip, ua, ref)
	if err != nil {
		return false, err
	}
	if err = tx.Commit(ctx); err != nil {
		return false, err
	}
	return true, nil
}

func Summarize(ctx context.Context, db *pgxpool.Pool, from, to *time.Time) (Summary, error) {
	out := Summary{ByOS: map[string]int64{}}
	if db == nil {
		return out, nil
	}
	row := db.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE kind='download'),
			COUNT(*) FILTER (WHERE kind='online'),
			COUNT(*) FILTER (WHERE kind='bound'),
			COUNT(DISTINCT NULLIF(visitor_id,'')),
			COUNT(DISTINCT user_id)
		FROM helper_install_events
		WHERE ($1::timestamptz IS NULL OR created_at >= $1)
		  AND ($2::timestamptz IS NULL OR created_at < $2)`, from, to)
	if err := row.Scan(&out.Downloads, &out.Online, &out.Bound, &out.UniqueVisitors, &out.UniqueUsers); err != nil {
		return out, err
	}
	rows, err := db.Query(ctx, `
		SELECT COALESCE(NULLIF(os,''), 'unknown'), COUNT(*)
		FROM helper_install_events
		WHERE kind='download'
		  AND ($1::timestamptz IS NULL OR created_at >= $1)
		  AND ($2::timestamptz IS NULL OR created_at < $2)
		GROUP BY 1 ORDER BY 2 DESC`, from, to)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var osName string
		var n int64
		if err := rows.Scan(&osName, &n); err != nil {
			return out, err
		}
		out.ByOS[osName] = n
	}
	return out, rows.Err()
}

func List(ctx context.Context, db *pgxpool.Pool, kind string, from, to *time.Time, limit, offset int) (ListResult, error) {
	out := ListResult{Items: []Row{}}
	if db == nil {
		return out, nil
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	kind = normalizeKind(kind)

	where := `WHERE ($1::timestamptz IS NULL OR created_at >= $1)
		AND ($2::timestamptz IS NULL OR created_at < $2)`
	args := []any{from, to}
	if kind != "" {
		where += ` AND kind=$3`
		args = append(args, kind)
	}
	countQ := `SELECT COUNT(*) FROM helper_install_events ` + where
	if err := db.QueryRow(ctx, countQ, args...).Scan(&out.Total); err != nil {
		return out, err
	}
	limitIdx := len(args) + 1
	offsetIdx := len(args) + 2
	q := `
		SELECT id, kind, os, source, visitor_id, user_id, account, ip, user_agent, referrer, created_at
		FROM helper_install_events ` + where + `
		ORDER BY created_at DESC, id DESC
		LIMIT $` + strconv.Itoa(limitIdx) + ` OFFSET $` + strconv.Itoa(offsetIdx)
	args = append(args, limit, offset)
	rows, err := db.Query(ctx, q, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var row Row
		if err := rows.Scan(&row.ID, &row.Kind, &row.OS, &row.Source, &row.VisitorID, &row.UserID, &row.Account, &row.IP, &row.UserAgent, &row.Referrer, &row.CreatedAt); err != nil {
			return out, err
		}
		out.Items = append(out.Items, row)
	}
	return out, rows.Err()
}
