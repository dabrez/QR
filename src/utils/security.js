const crypto = require('crypto');

// Generate cryptographically secure random strings
const generateSecureToken = (length = 32) => {
  return crypto.randomBytes(length).toString('hex');
};

// Hash sensitive data
const hashData = (data, salt = null) => {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(data, actualSalt, 100000, 64, 'sha512').toString('hex');
  return { hash, salt: actualSalt };
};

// Verify hashed data
const verifyHash = (data, hash, salt) => {
  const verifyHash = crypto.pbkdf2Sync(data, salt, 100000, 64, 'sha512').toString('hex');
  return hash === verifyHash;
};

// Encrypt sensitive data
const encrypt = (text) => {
  if (!process.env.ENCRYPTION_KEY) {
    throw new Error('ENCRYPTION_KEY environment variable is required');
  }
  
  const algorithm = 'aes-256-gcm';
  const key = crypto.scryptSync(process.env.ENCRYPTION_KEY, 'salt', 32);
  const iv = crypto.randomBytes(16);
  
  const cipher = crypto.createCipher(algorithm, key);
  cipher.setAAD(Buffer.from('auth-data'));
  
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  const authTag = cipher.getAuthTag();
  
  return {
    encrypted,
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex')
  };
};

// Decrypt sensitive data
const decrypt = (encryptedData) => {
  if (!process.env.ENCRYPTION_KEY) {
    throw new Error('ENCRYPTION_KEY environment variable is required');
  }
  
  const algorithm = 'aes-256-gcm';
  const key = crypto.scryptSync(process.env.ENCRYPTION_KEY, 'salt', 32);
  
  const decipher = crypto.createDecipher(algorithm, key);
  decipher.setAAD(Buffer.from('auth-data'));
  decipher.setAuthTag(Buffer.from(encryptedData.authTag, 'hex'));
  
  let decrypted = decipher.update(encryptedData.encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
};

// Validate IP address
const isValidIP = (ip) => {
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  const ipv6Regex = /^([0-9a-f]{1,4}:){7}[0-9a-f]{1,4}$/i;
  
  if (ipv4Regex.test(ip)) {
    return ip.split('.').every(octet => parseInt(octet) <= 255);
  }
  
  return ipv6Regex.test(ip);
};

// Sanitize user input
const sanitizeInput = (input) => {
  if (typeof input !== 'string') {
    return input;
  }
  
  return input
    .replace(/[<>]/g, '') // Remove potential XSS characters
    .replace(/['"]/g, '') // Remove quotes
    .trim()
    .substring(0, 1000); // Limit length
};

// Generate CSRF tokens
const generateCSRFToken = () => {
  return crypto.randomBytes(32).toString('base64url');
};

// Validate CSRF token
const validateCSRFToken = (token, expected) => {
  if (!token || !expected) {
    return false;
  }
  
  return crypto.timingSafeEqual(
    Buffer.from(token, 'base64url'),
    Buffer.from(expected, 'base64url')
  );
};

// Check for suspicious patterns
const detectSuspiciousActivity = (userAgent, ip) => {
  const suspiciousPatterns = [
    /bot|crawler|spider|scraper/i,
    /curl|wget|postman|insomnia/i,
    /python|java|php|ruby|perl/i
  ];
  
  const isSuspiciousUserAgent = suspiciousPatterns.some(pattern => pattern.test(userAgent));
  const isLoopback = ip === '127.0.0.1' || ip === '::1';
  const isPrivate = /^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(ip);
  
  return {
    suspiciousUserAgent: isSuspiciousUserAgent,
    isLoopback,
    isPrivate,
    riskScore: (isSuspiciousUserAgent ? 1 : 0) + (isLoopback ? 0.5 : 0) + (isPrivate ? 0.3 : 0)
  };
};

module.exports = {
  generateSecureToken,
  hashData,
  verifyHash,
  encrypt,
  decrypt,
  isValidIP,
  sanitizeInput,
  generateCSRFToken,
  validateCSRFToken,
  detectSuspiciousActivity
};