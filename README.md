# QR Code Authentication Microservice

A complete microservice for QR code-based authentication similar to Discord's login system. Compatible with OAuth providers and designed for integration with web applications and mobile apps.

## 🚀 Features

- **QR Code Generation**: Generate secure QR codes for authentication sessions
- **Real-time Communication**: WebSocket-based real-time updates between browser and mobile
- **OAuth Integration**: Compatible with OAuth 2.0 providers (GitHub, Google, Discord, etc.)
- **JWT Tokens**: Secure JWT token generation and validation
- **Session Management**: Robust session handling with Redis storage
- **Security Features**: Rate limiting, CSRF protection, input validation
- **Database Support**: PostgreSQL schema for audit logs and session persistence
- **Docker Ready**: Complete Docker Compose setup for easy deployment

## 🏗️ Architecture

The authentication flow works as follows:

1. **Web Browser**: Requests QR code from the service
2. **QR Generation**: Service generates unique session ID and QR code
3. **Mobile Scan**: User scans QR code with mobile app
4. **OAuth Flow**: Mobile app initiates OAuth with the configured provider
5. **Token Exchange**: Service exchanges OAuth tokens for JWT
6. **Browser Login**: Browser receives JWT token for authenticated session

## 📋 Prerequisites

- Node.js 16+
- Redis
- PostgreSQL (optional, for persistent storage)
- Docker & Docker Compose (optional, for containerized deployment)

## 🛠️ Installation

### Option 1: Docker Compose (Recommended)

1. Clone and setup:
```bash
git clone <repository-url>
cd qr-auth-microservice
cp .env.example .env
```

2. Configure your OAuth provider in `.env`:
```env
OAUTH_CLIENT_ID=your-oauth-client-id
OAUTH_CLIENT_SECRET=your-oauth-client-secret
OAUTH_PROVIDER_URL=https://your-oauth-provider.com
OAUTH_REDIRECT_URI=http://localhost:3000/auth/callback
```

3. Start all services:
```bash
docker-compose up -d
```

### Option 2: Manual Setup

1. Install dependencies:
```bash
npm install
```

2. Setup Redis and PostgreSQL locally

3. Configure environment variables:
```bash
cp .env.example .env
# Edit .env with your configuration
```

4. Initialize database:
```bash
psql -h localhost -U qrauth -d qrauth -f database/schema.sql
```

5. Start the service:
```bash
npm start
```

## 📡 API Endpoints

### QR Code Management
- `POST /api/qr/generate` - Generate new QR code
- `GET /api/qr/status/:sessionId` - Check QR session status
- `POST /api/qr/validate` - Validate QR code data

### Authentication
- `GET /api/auth/oauth/url` - Get OAuth authorization URL
- `GET /api/auth/callback` - OAuth callback handler
- `POST /api/auth/exchange` - Exchange session for JWT token
- `POST /api/auth/verify` - Verify JWT token
- `POST /api/auth/refresh` - Refresh access token

### Health Check
- `GET /health` - Service health check

## 🔌 WebSocket Events

### Browser Events
- `join-qr-session` - Join a QR authentication session
- `qr-scanned` - QR code was scanned
- `auth-confirmed` - Authentication confirmed
- `auth-denied` - Authentication denied
- `oauth-completed` - OAuth flow completed

### Mobile Events
- `mobile-scan` - Notify that QR was scanned
- `confirm-auth` - Confirm authentication
- `deny-auth` - Deny authentication

## 🧪 Testing

### Web Client Demo
Open `examples/web-client.html` in your browser to test the complete flow:

1. Click "Generate QR Code"
2. Use the mobile simulator or real mobile app to scan
3. Complete OAuth authentication
4. Browser receives JWT token

### Mobile Simulator
Open `examples/mobile-simulator.html` to simulate mobile scanning:

1. Copy QR data from the web client
2. Paste into mobile simulator
3. Approve or deny authentication
4. See real-time updates in web client

## 🔧 Configuration

Key environment variables:

```env
# Server
PORT=3000
NODE_ENV=development

# Redis
REDIS_URL=redis://localhost:6379

# Database (optional)
POSTGRES_URL=postgresql://user:pass@localhost:5432/qrauth

# JWT
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=15m

# OAuth Provider
OAUTH_CLIENT_ID=your-client-id
OAUTH_CLIENT_SECRET=your-client-secret
OAUTH_PROVIDER_URL=https://github.com
OAUTH_REDIRECT_URI=http://localhost:3000/auth/callback

# Security
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001
SESSION_TIMEOUT=300000
QR_CODE_TIMEOUT=60000
```

## 🔐 OAuth Provider Setup

### GitHub OAuth App
1. Go to GitHub Settings > Developer settings > OAuth Apps
2. Create new OAuth App with:
   - Authorization callback URL: `http://localhost:3000/auth/callback`
   - Homepage URL: `http://localhost:3000`

### Google OAuth 2.0
1. Go to Google Cloud Console > APIs & Services > Credentials
2. Create OAuth 2.0 Client ID with:
   - Authorized redirect URI: `http://localhost:3000/auth/callback`

### Discord Application
1. Go to Discord Developer Portal > Applications
2. Create new application and add OAuth2 redirect:
   - Redirect URL: `http://localhost:3000/auth/callback`

## 🛡️ Security Features

- **Rate Limiting**: Configurable rate limits for sensitive endpoints
- **CSRF Protection**: Built-in CSRF token validation
- **Input Sanitization**: Automatic input cleaning and validation
- **JWT Security**: Secure token generation with configurable expiration
- **Session Isolation**: Each QR session is cryptographically unique
- **Audit Logging**: Complete audit trail of authentication events
- **Suspicious Activity Detection**: Automatic detection of unusual patterns

## 📊 Monitoring

The service includes comprehensive monitoring:

- **Health Checks**: Built-in health endpoints
- **Audit Logs**: All authentication events logged
- **Security Events**: Suspicious activity tracking
- **Rate Limit Monitoring**: Track rate limit violations
- **Session Analytics**: Session success/failure rates

Optional management UIs (with Docker Compose):
- Redis Commander: `http://localhost:8081`
- pgAdmin: `http://localhost:8080`

## 🚀 Production Deployment

For production deployment:

1. **Environment Security**:
   ```env
   NODE_ENV=production
   JWT_SECRET=crypto-secure-secret-key
   ENCRYPTION_KEY=another-secure-key
   ```

2. **SSL/TLS**: Use HTTPS for all endpoints
3. **Redis Clustering**: Use Redis Cluster for high availability
4. **Database**: Use managed PostgreSQL with backups
5. **Load Balancing**: Use load balancer for multiple instances
6. **Monitoring**: Set up application monitoring and alerting

## 🤝 Integration Examples

### Express.js Middleware
```javascript
const jwt = require('jsonwebtoken');

const authenticateQR = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

app.get('/protected', authenticateQR, (req, res) => {
  res.json({ message: `Hello ${req.user.username}!` });
});
```

### React.js Hook
```javascript
import { useEffect, useState } from 'react';
import io from 'socket.io-client';

export const useQRAuth = () => {
  const [qrCode, setQRCode] = useState(null);
  const [authToken, setAuthToken] = useState(null);
  const [status, setStatus] = useState('idle');

  const generateQR = async () => {
    const response = await fetch('/api/qr/generate', { method: 'POST' });
    const data = await response.json();
    setQRCode(data.qrCode);
    setStatus('waiting');
    
    const socket = io();
    socket.emit('join-qr-session', { sessionId: data.sessionId });
    
    socket.on('oauth-completed', async () => {
      const tokenResponse = await fetch('/api/auth/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: data.sessionId })
      });
      const tokenData = await tokenResponse.json();
      setAuthToken(tokenData.token);
      setStatus('authenticated');
    });
  };

  return { qrCode, authToken, status, generateQR };
};
```

## 📖 License

MIT License - see LICENSE file for details.

## 🤝 Contributing

1. Fork the repository
2. Create feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open Pull Request

## ❓ Support

For issues and questions:
- Create an issue in the repository
- Check existing documentation
- Review the example implementations

---

Built with ❤️ for secure, seamless authentication experiences.