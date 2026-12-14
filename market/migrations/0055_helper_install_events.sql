-- 闲猫助手安装统计：下载 / 本机在线 / 账号绑定
CREATE TABLE helper_install_events (
    id bigserial PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('download', 'online', 'bound')),
    os text NOT NULL DEFAULT '' CHECK (os IN ('', 'macos', 'windows', 'linux')),
    source text NOT NULL DEFAULT '' CHECK (char_length(source) <= 64),
    visitor_id text NOT NULL DEFAULT '' CHECK (visitor_id = '' OR visitor_id ~ '^[A-Za-z0-9_-]{8,64}$'),
    user_id bigint REFERENCES users (id),
    account text NOT NULL DEFAULT '' CHECK (char_length(account) <= 320),
    ip text NOT NULL DEFAULT '' CHECK (char_length(ip) <= 64),
    user_agent text NOT NULL DEFAULT '' CHECK (char_length(user_agent) <= 512),
    referrer text NOT NULL DEFAULT '' CHECK (char_length(referrer) <= 512),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX helper_install_events_time_idx ON helper_install_events (created_at DESC, id DESC);
CREATE INDEX helper_install_events_kind_time_idx ON helper_install_events (kind, created_at DESC);
CREATE INDEX helper_install_events_os_time_idx ON helper_install_events (os, created_at DESC);
CREATE INDEX helper_install_events_user_idx ON helper_install_events (user_id, created_at DESC)
    WHERE user_id IS NOT NULL;
CREATE INDEX helper_install_events_visitor_idx ON helper_install_events (visitor_id, kind, created_at DESC)
    WHERE visitor_id <> '';

INSERT INTO iam_resources (id, parent_id, name, kind, path, icon, sort)
VALUES ('console.ops.helper-installs', 'console.ops', '助手安装', 'menu', '/admin/market/helper-installs', 'download', 75)
ON CONFLICT (id) DO NOTHING;

INSERT INTO iam_role_resources (role_id, resource_id)
SELECT id, 'console.ops.helper-installs' FROM iam_roles WHERE code IN ('platform_admin', 'operator')
ON CONFLICT DO NOTHING;
