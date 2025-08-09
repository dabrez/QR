-- QR Authentication Microservice Database Schema
-- This schema supports PostgreSQL but can be adapted for other databases

-- Sessions table for QR authentication sessions
CREATE TABLE IF NOT EXISTS qr_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id VARCHAR(255) UNIQUE NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    browser_socket_id VARCHAR(255),
    mobile_socket_id VARCHAR(255),
    user_agent TEXT,
    ip_address INET,
    scanned_at TIMESTAMP WITH TIME ZONE,
    authenticated_at TIMESTAMP WITH TIME ZONE,
    oauth_completed_at TIMESTAMP WITH TIME ZONE,
    denied_at TIMESTAMP WITH TIME ZONE
);

-- OAuth sessions table for storing OAuth authentication data
CREATE TABLE IF NOT EXISTS oauth_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id VARCHAR(255) NOT NULL REFERENCES qr_sessions(session_id) ON DELETE CASCADE,
    provider VARCHAR(100) NOT NULL,
    user_id VARCHAR(255) NOT NULL,
    username VARCHAR(255),
    email VARCHAR(320),
    access_token_hash TEXT, -- Encrypted/hashed access token
    refresh_token_hash TEXT, -- Encrypted/hashed refresh token
    token_expires_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    last_refreshed_at TIMESTAMP WITH TIME ZONE
);

-- JWT tokens table for tracking issued tokens
CREATE TABLE IF NOT EXISTS jwt_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id VARCHAR(255) NOT NULL,
    token_hash VARCHAR(255) NOT NULL, -- Hash of the JWT token
    user_id VARCHAR(255) NOT NULL,
    issued_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_reason VARCHAR(255),
    ip_address INET,
    user_agent TEXT
);

-- Audit log for security monitoring
CREATE TABLE IF NOT EXISTS auth_audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id VARCHAR(255),
    event_type VARCHAR(100) NOT NULL, -- e.g., 'qr_generated', 'qr_scanned', 'oauth_completed', 'token_issued'
    user_id VARCHAR(255),
    ip_address INET,
    user_agent TEXT,
    success BOOLEAN DEFAULT TRUE,
    error_message TEXT,
    metadata JSONB, -- Additional event-specific data
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Rate limiting table
CREATE TABLE IF NOT EXISTS rate_limits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    identifier VARCHAR(255) NOT NULL, -- IP address or user ID
    resource VARCHAR(100) NOT NULL, -- e.g., 'qr_generate', 'oauth_callback'
    count INTEGER NOT NULL DEFAULT 1,
    window_start TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    UNIQUE(identifier, resource, window_start)
);

-- Security events table for monitoring suspicious activity
CREATE TABLE IF NOT EXISTS security_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type VARCHAR(100) NOT NULL, -- e.g., 'suspicious_user_agent', 'multiple_failures', 'rate_limit_exceeded'
    severity VARCHAR(50) NOT NULL DEFAULT 'medium', -- low, medium, high, critical
    session_id VARCHAR(255),
    user_id VARCHAR(255),
    ip_address INET,
    user_agent TEXT,
    description TEXT NOT NULL,
    metadata JSONB,
    resolved BOOLEAN DEFAULT FALSE,
    resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_qr_sessions_session_id ON qr_sessions(session_id);
CREATE INDEX IF NOT EXISTS idx_qr_sessions_status ON qr_sessions(status);
CREATE INDEX IF NOT EXISTS idx_qr_sessions_expires_at ON qr_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_qr_sessions_created_at ON qr_sessions(created_at);

CREATE INDEX IF NOT EXISTS idx_oauth_sessions_session_id ON oauth_sessions(session_id);
CREATE INDEX IF NOT EXISTS idx_oauth_sessions_user_id ON oauth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_oauth_sessions_provider ON oauth_sessions(provider);

CREATE INDEX IF NOT EXISTS idx_jwt_tokens_session_id ON jwt_tokens(session_id);
CREATE INDEX IF NOT EXISTS idx_jwt_tokens_user_id ON jwt_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_jwt_tokens_expires_at ON jwt_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_jwt_tokens_token_hash ON jwt_tokens(token_hash);

CREATE INDEX IF NOT EXISTS idx_auth_audit_log_session_id ON auth_audit_log(session_id);
CREATE INDEX IF NOT EXISTS idx_auth_audit_log_event_type ON auth_audit_log(event_type);
CREATE INDEX IF NOT EXISTS idx_auth_audit_log_user_id ON auth_audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_audit_log_created_at ON auth_audit_log(created_at);

CREATE INDEX IF NOT EXISTS idx_rate_limits_identifier_resource ON rate_limits(identifier, resource);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires_at ON rate_limits(expires_at);

CREATE INDEX IF NOT EXISTS idx_security_events_event_type ON security_events(event_type);
CREATE INDEX IF NOT EXISTS idx_security_events_severity ON security_events(severity);
CREATE INDEX IF NOT EXISTS idx_security_events_resolved ON security_events(resolved);
CREATE INDEX IF NOT EXISTS idx_security_events_created_at ON security_events(created_at);

-- Functions for automatic timestamp updates
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Triggers for automatic timestamp updates
CREATE TRIGGER update_qr_sessions_updated_at 
    BEFORE UPDATE ON qr_sessions 
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_oauth_sessions_updated_at 
    BEFORE UPDATE ON oauth_sessions 
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Cleanup function for expired sessions
CREATE OR REPLACE FUNCTION cleanup_expired_sessions()
RETURNS void AS $$
BEGIN
    -- Delete expired QR sessions
    DELETE FROM qr_sessions WHERE expires_at < CURRENT_TIMESTAMP;
    
    -- Delete expired JWT tokens
    DELETE FROM jwt_tokens WHERE expires_at < CURRENT_TIMESTAMP;
    
    -- Delete expired rate limit entries
    DELETE FROM rate_limits WHERE expires_at < CURRENT_TIMESTAMP;
    
    -- Delete old audit log entries (older than 90 days)
    DELETE FROM auth_audit_log WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '90 days';
    
    -- Delete resolved security events older than 30 days
    DELETE FROM security_events 
    WHERE resolved = TRUE 
    AND resolved_at < CURRENT_TIMESTAMP - INTERVAL '30 days';
END;
$$ language 'plpgsql';

-- View for active sessions
CREATE OR REPLACE VIEW active_qr_sessions AS
SELECT 
    session_id,
    status,
    created_at,
    expires_at,
    scanned_at,
    authenticated_at,
    oauth_completed_at,
    ip_address,
    EXTRACT(EPOCH FROM (expires_at - CURRENT_TIMESTAMP)) as seconds_until_expiry
FROM qr_sessions 
WHERE expires_at > CURRENT_TIMESTAMP 
AND status IN ('pending', 'scanned', 'authenticated', 'oauth_completed');

-- View for user authentication statistics
CREATE OR REPLACE VIEW user_auth_stats AS
SELECT 
    o.user_id,
    o.username,
    o.provider,
    COUNT(*) as total_authentications,
    MAX(o.created_at) as last_authentication,
    COUNT(CASE WHEN o.created_at > CURRENT_TIMESTAMP - INTERVAL '24 hours' THEN 1 END) as authentications_today,
    COUNT(CASE WHEN o.created_at > CURRENT_TIMESTAMP - INTERVAL '7 days' THEN 1 END) as authentications_this_week
FROM oauth_sessions o
GROUP BY o.user_id, o.username, o.provider;

-- Initial data for testing (optional)
-- INSERT INTO qr_sessions (session_id, status, expires_at) 
-- VALUES ('test-session-1', 'pending', CURRENT_TIMESTAMP + INTERVAL '5 minutes');

COMMENT ON TABLE qr_sessions IS 'Stores QR code authentication session data';
COMMENT ON TABLE oauth_sessions IS 'Stores OAuth authentication data linked to QR sessions';
COMMENT ON TABLE jwt_tokens IS 'Tracks issued JWT tokens for authentication';
COMMENT ON TABLE auth_audit_log IS 'Audit log for all authentication events';
COMMENT ON TABLE rate_limits IS 'Rate limiting data for various endpoints';
COMMENT ON TABLE security_events IS 'Security events and suspicious activity monitoring';