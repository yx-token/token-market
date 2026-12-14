package httpapi

import (
	"strings"
	"testing"
)

func TestHelperInstallsAdminResource(t *testing.T) {
	s := &Server{}
	found := false
	for _, rt := range s.adminRoutes() {
		if !strings.Contains(rt.pattern, "/helper-installs") {
			continue
		}
		found = true
		ids := adminRouteResources(rt.pattern)
		if len(ids) != 1 || ids[0] != "console.ops.helper-installs" {
			t.Fatalf("route %s permissions %v", rt.pattern, ids)
		}
	}
	if !found {
		t.Fatal("missing GET /api/admin/helper-installs")
	}
}
