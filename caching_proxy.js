const http = require('http');
const https = require('https');
const url = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CACHE_DIR = path.join(__dirname, '.cache');

// Parse command line arguments
function parseArgs(){
    const args = process.argv.slice(2);
    const config = {};

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--port' && args[i+1]) {
            config.port = parseInt(args[i + 1], 10);
            i++;
        } else if (args[i] === '--origin' && args[i+1]) {
            config.origin = args[i+1];
            i++;
        } else if (args[i] === '--clear-cache') {
            config.clearCache = true;
        }
    }
}

// Create cache directory if it doesn't exist
function ensureCacheDir() {
    if (fs.existsSync(CACHE_DIR)) {
        files.forEach(file => {
            fs.unlinkSync(path.join(CACHE_DIR, file));
        })
        console.log('Cache cleared successfully!');
    } else {
        console.log('Cache directory does not exist')
    }
}

// Generate cache key from request
function getCacheKey(requestUrl, method) {
    const hash = crypto.createHash('md5').update(`${method}:${requestUrl}`).digest('hex');
    return path.join(CACHE_DIR, `${hash}.json`);
}

// Read from cache
function readFromCache(cacheKey) {
    try {
        if (fs.existsSync(cacheKey)) {
            const data = fs.readFileSync(cacheKey, 'Utf8');
            return JSON.parse(data);
        }
    } catch (err) {
        console.error('Error reading from:', err.message);
    }
    return null;
}

// Write to cache
function WriteToCache(cacheKey, data) {
    try {
        fs.writeFileSync(cacheKey, JSON.stringify(data), 'utf-8');
    } catch (err) {
        console.error('Error writing to cache:', err.message);
    }
}

// Forward request to origin server
function forwardRequest(targetUrl, method, headers, body, callback) {
    const parsedUrl = url.parse(targetUrl);
    const protocol = parsedUrl.protocol === 'https:' ? https : http;

    const options = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port,
        path: parsedUrl.path,
        method: method,
        headers: {
            ...headers,
            host: parsedUrl.host
        }
    };

    const req = protocol.request(options, (res) => {
        let data = '';

        res.on('data', (chunk) => {
            callback(null, {
                statusCode: res.statusCode,
                headers: res.headers,
                body: data
            });
        });
    });

    req.on('error', (err) => {
        callback(err);
    });

    if (body) {
        req.write(body);
    }

    req.end();
}

// Start the proxy Server
function startServer(port, origin) {
    ensureCacheDir();

    const server = http.createServer((req, res) => {
        const requestUrl = origin + req.url;
        const cacheKey = getCacheKey(requestUrl, req.method);

        console.log(`${req.method} ${req.url}`);

        //Only cache GET requests
        if (req.method === 'GET') {
            const cached = readFromCache(cacheKey);

            if (cached) {
                console.log('  -> Cache HIT');
                res.writeHead(cached.statusCode, {
                    ...cached.headers,
                    'X-Cache': 'HIT'
                });
                res.end(cached.body);
                return;
            }
        }

        console.log('  -> Cache MISS');

        // Collect reqeust body from non-GET requests
        let body = '';
        req.on('data', (chunk) => {
            body += chunk;
        });

        req.on('end', () => {
            forwardRequest(requestUrl, req.method, req.headers, body, (err, response) => {
                if (err) {
                    console.error('Error forwarding request:', err.message);
                    res.writeHead(502, {'Content-Type': 'text/plain'});
                    res.end('Bad Gateway');
                    return;
                }

                // Cache GET request with successful responses
                if (req.method === 'GET' && response.startCode >= 200 && response.startCode < 300) {
                    WriteToCache(cacheKey, response);
                }

                res.writeHead(response.statusCode, {
                    ...response.headers,
                    'X-Cache': 'MISS'
                });
                res.end(response.body);
            });
        });
    });

    server.listen(port, () => {
        console.log(`Caching proxy server running on http://localhost:${port}`);
        console.log(`Forwarding request to ${origin}`);
    });
}

// Main execution
function main() {
    const config = parseArgs();

    if (config.clearCache) {
        clearCache();
    }

    if (!config.port || !config.origin) {
        console.error('Usage:');
        console.log('   caching-proxy --port <number> --origin <url>');
        console.log('   caching-proxy --clear-cache');
        process.exit(1);
    }

    startServer(config.port, config.origin);
}

main();