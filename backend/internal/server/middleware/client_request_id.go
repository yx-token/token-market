package middleware

import (
	"context"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/yx-token/token-market/internal/pkg/ctxkey"
	"github.com/yx-token/token-market/internal/pkg/logger"
	"go.uber.org/zap"
)

const clientRequestIDHeader = "X-Client-Request-ID"

// ClientRequestID ensures every request has a unique client_request_id in request.Context().
//
// This is used by the Ops monitoring module for end-to-end request correlation.
// Inbound X-Client-Request-ID is honored (same length rules as X-Request-ID) so Edge can
// assign the id before upstream Do(); that keeps usage_logs and edge_attempts joinable
// even when Edge times out before response headers arrive.
func ClientRequestID() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request == nil {
			c.Next()
			return
		}

		id := ""
		if hdr, ok := normalizeCorrelationID(c.GetHeader(clientRequestIDHeader)); ok {
			id = hdr
		} else if v, _ := c.Request.Context().Value(ctxkey.ClientRequestID).(string); strings.TrimSpace(v) != "" {
			if normalized, valid := normalizeCorrelationID(v); valid {
				id = normalized
			}
		}
		if id == "" {
			id = uuid.New().String()
		}

		c.Header(clientRequestIDHeader, id)
		ctx := context.WithValue(c.Request.Context(), ctxkey.ClientRequestID, id)
		requestLogger := logger.FromContext(ctx).With(zap.String("client_request_id", strings.TrimSpace(id)))
		ctx = logger.IntoContext(ctx, requestLogger)
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	}
}
