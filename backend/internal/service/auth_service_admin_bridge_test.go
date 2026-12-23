//go:build unit

package service

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/yx-token/token-market/internal/config"
	infraerrors "github.com/yx-token/token-market/internal/pkg/errors"
)

func TestIssueAdminBridgeSession_OK(t *testing.T) {
	repo := &userRepoStub{user: &User{
		ID: 9, Email: "admin@example.com", Role: RoleAdmin, Status: StatusActive, TokenVersion: 1,
	}}
	svc := NewAuthService(nil, repo, nil, &refreshTokenCacheStub{}, &config.Config{
		JWT: config.JWTConfig{Secret: "bridge-test-secret", AccessTokenExpireMinutes: 60, RefreshTokenExpireDays: 7},
	}, nil, nil, nil, nil, nil, nil, nil, nil)

	pair, user, err := svc.IssueAdminBridgeSession(context.Background(), "Admin@Example.com")
	require.NoError(t, err)
	require.NotNil(t, pair)
	require.NotEmpty(t, pair.AccessToken)
	require.NotEmpty(t, pair.RefreshToken)
	require.Equal(t, 9, int(user.ID))
	require.Equal(t, "admin@example.com", user.Email)
}

func TestIssueAdminBridgeSession_RejectsNonAdmin(t *testing.T) {
	repo := &userRepoStub{user: &User{
		ID: 3, Email: "user@example.com", Role: RoleUser, Status: StatusActive,
	}}
	svc := NewAuthService(nil, repo, nil, &refreshTokenCacheStub{}, &config.Config{
		JWT: config.JWTConfig{Secret: "bridge-test-secret", AccessTokenExpireMinutes: 60},
	}, nil, nil, nil, nil, nil, nil, nil, nil)

	_, _, err := svc.IssueAdminBridgeSession(context.Background(), "user@example.com")
	require.Error(t, err)
	var appErr *infraerrors.ApplicationError
	require.True(t, errors.As(err, &appErr))
	require.Equal(t, "ADMIN_REQUIRED", appErr.Reason)
}

func TestIssueAdminBridgeSession_RejectsInactive(t *testing.T) {
	repo := &userRepoStub{user: &User{
		ID: 4, Email: "admin@example.com", Role: RoleAdmin, Status: StatusDisabled,
	}}
	svc := NewAuthService(nil, repo, nil, &refreshTokenCacheStub{}, &config.Config{
		JWT: config.JWTConfig{Secret: "bridge-test-secret", AccessTokenExpireMinutes: 60},
	}, nil, nil, nil, nil, nil, nil, nil, nil)

	_, _, err := svc.IssueAdminBridgeSession(context.Background(), "admin@example.com")
	require.ErrorIs(t, err, ErrUserNotActive)
}

func TestIssueAdminBridgeSession_UnknownEmail(t *testing.T) {
	svc := NewAuthService(nil, &userRepoStub{}, nil, &refreshTokenCacheStub{}, &config.Config{
		JWT: config.JWTConfig{Secret: "bridge-test-secret", AccessTokenExpireMinutes: 60},
	}, nil, nil, nil, nil, nil, nil, nil, nil)

	_, _, err := svc.IssueAdminBridgeSession(context.Background(), "missing@example.com")
	require.ErrorIs(t, err, ErrInvalidCredentials)
}
