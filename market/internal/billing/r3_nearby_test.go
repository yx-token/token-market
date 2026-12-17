package billing

import (
	"testing"
	"time"
)

func TestR3NearbyWindowCoversDelayedUsage(t *testing.T) {
	// 用量入库常晚于 Edge 首字节超时；窗口过窄会把正常超时计成真孤儿并误冻 Key。
	if r3NearbyWindow < 30*time.Minute {
		t.Fatalf("r3NearbyWindow=%s, want >= 30m", r3NearbyWindow)
	}
}
