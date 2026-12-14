package httpapi

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/yx-token/token-market/market/internal/helperstats"
	"github.com/yx-token/token-market/market/internal/platform/httpx"
	"github.com/yx-token/token-market/market/internal/promo"
)

type helperEventIn struct {
	Kind      string `json:"kind"`
	OS        string `json:"os"`
	Source    string `json:"source"`
	VisitorID string `json:"visitor_id"`
	Referrer  string `json:"referrer"`
}

func (s *Server) softAttachUser(r *http.Request) *http.Request {
	if _, ok := httpx.UserFrom(r.Context()); ok || s.Issuer == nil {
		return r
	}
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || token == "" {
		return r
	}
	claims, err := s.Issuer.Parse(token)
	if err != nil {
		return r
	}
	return r.WithContext(httpx.WithUser(r.Context(), claims))
}

func (s *Server) recordHelperEvent(w http.ResponseWriter, r *http.Request) error {
	r = s.softAttachUser(r)
	var in helperEventIn
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	ev := helperstats.Event{
		Kind:      in.Kind,
		OS:        in.OS,
		Source:    in.Source,
		VisitorID: in.VisitorID,
		IP:        httpx.ClientIP(r),
		UserAgent: r.UserAgent(),
		Referrer:  in.Referrer,
	}
	if c, ok := httpx.UserFrom(r.Context()); ok {
		uid := c.UserID
		ev.UserID = &uid
		ev.Account = s.lookupAccountEmail(r, uid)
	}
	accepted, err := helperstats.Record(r.Context(), s.DB, ev)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"accepted": accepted})
}

func (s *Server) lookupAccountEmail(r *http.Request, userID int64) string {
	if s.Accounts == nil || userID <= 0 {
		return ""
	}
	u, err := s.Accounts.Get(r.Context(), userID)
	if err != nil || u == nil {
		return ""
	}
	return strings.TrimSpace(u.Email)
}

func (s *Server) recordHelperDownloadQuietly(r *http.Request, osName, source string) {
	if s.DB == nil {
		return
	}
	r = s.softAttachUser(r)
	visitor := strings.TrimSpace(r.URL.Query().Get("visitor"))
	if visitor == "" {
		visitor = strings.TrimSpace(r.URL.Query().Get("visitor_id"))
	}
	src := strings.TrimSpace(source)
	if src == "" {
		src = strings.TrimSpace(r.URL.Query().Get("source"))
	}
	if src == "" {
		src = "download"
	}
	ev := helperstats.Event{
		Kind:      helperstats.KindDownload,
		OS:        osName,
		Source:    src,
		VisitorID: visitor,
		IP:        httpx.ClientIP(r),
		UserAgent: r.UserAgent(),
		Referrer:  r.Referer(),
	}
	if c, ok := httpx.UserFrom(r.Context()); ok {
		uid := c.UserID
		ev.UserID = &uid
		ev.Account = s.lookupAccountEmail(r, uid)
	}
	_, _ = helperstats.Record(r.Context(), s.DB, ev)
}

func (s *Server) recordHelperBoundQuietly(r *http.Request, userID int64, source string) {
	if s.DB == nil || userID <= 0 {
		return
	}
	src := strings.TrimSpace(source)
	if src == "" {
		src = "helper-auth"
	}
	uid := userID
	ev := helperstats.Event{
		Kind:      helperstats.KindBound,
		Source:    src,
		UserID:    &uid,
		Account:   s.lookupAccountEmail(r, userID),
		IP:        httpx.ClientIP(r),
		UserAgent: r.UserAgent(),
		Referrer:  r.Referer(),
	}
	_, _ = helperstats.Record(r.Context(), s.DB, ev)
}

func (s *Server) adminHelperInstalls(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	period, err := promo.ParseRange(q.Get("from"), q.Get("to"), true, time.Now())
	if err != nil {
		return err
	}
	from, to, err := helperInstallBounds(period)
	if err != nil {
		return err
	}
	sum, err := helperstats.Summarize(r.Context(), s.DB, from, to)
	if err != nil {
		return err
	}
	limit, _ := strconv.Atoi(q.Get("page_size"))
	page, _ := strconv.Atoi(q.Get("page"))
	if page <= 0 {
		page = 1
	}
	offset := (page - 1) * limit
	list, err := helperstats.List(r.Context(), s.DB, q.Get("kind"), from, to, limit, offset)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{
		"from":    period.From,
		"to":      period.To,
		"summary": sum,
		"events":  list,
		"page":    page,
	})
}

var helperInstallTZ = time.FixedZone("Asia/Shanghai", 8*60*60)

// helperInstallBounds 把促销渠道的日期区间转成 [from, to) 时间戳，与 promo.ParseRange 口径一致。
func helperInstallBounds(period promo.Range) (from, to *time.Time, err error) {
	if period.From != nil {
		start, parseErr := time.ParseInLocation("2006-01-02", *period.From, helperInstallTZ)
		if parseErr != nil {
			return nil, nil, httpx.BadRequest("INVALID_DATE_RANGE", "dates must use YYYY-MM-DD")
		}
		from = &start
	}
	if period.To != nil {
		endDay, parseErr := time.ParseInLocation("2006-01-02", *period.To, helperInstallTZ)
		if parseErr != nil {
			return nil, nil, httpx.BadRequest("INVALID_DATE_RANGE", "dates must use YYYY-MM-DD")
		}
		exclusive := endDay.AddDate(0, 0, 1)
		to = &exclusive
	}
	return from, to, nil
}
