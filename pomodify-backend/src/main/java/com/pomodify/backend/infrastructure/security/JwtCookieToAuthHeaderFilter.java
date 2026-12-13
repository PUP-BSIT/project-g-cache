package com.pomodify.backend.infrastructure.security;


import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;
import jakarta.servlet.http.HttpServletRequestWrapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Filter that extracts accessToken from cookies and sets it as Authorization header if missing.
 */
public class JwtCookieToAuthHeaderFilter extends OncePerRequestFilter {
    private static final Logger logger = LoggerFactory.getLogger(JwtCookieToAuthHeaderFilter.class);
    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String uri = request.getRequestURI();
        
        // Skip filter for refresh endpoint to avoid validating expired access tokens
        if (uri.contains("/auth/refresh")) {
            filterChain.doFilter(request, response);
            return;
        }

        String authHeader = request.getHeader("Authorization");
        if (authHeader == null || authHeader.isEmpty()) {
            if (request.getCookies() != null) {
                boolean isAdminRoute = uri != null && (uri.startsWith("/admin") || uri.startsWith("/api/v2/admin"));
                String targetCookieName = isAdminRoute ? "adminAccessToken" : "accessToken";
                String cookieToken = null;
                for (Cookie cookie : request.getCookies()) {
                    if (targetCookieName.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isEmpty()) {
                        cookieToken = cookie.getValue();
                        break;
                    }
                }
                if (cookieToken != null) {
                    final String resolvedToken = cookieToken;
                    HttpServletRequestWrapper wrapped = new HttpServletRequestWrapper(request) {
                        @Override
                        public String getHeader(String name) {
                            if ("Authorization".equalsIgnoreCase(name)) {
                                return "Bearer " + resolvedToken;
                            }
                            return super.getHeader(name);
                        }
                    };
                    filterChain.doFilter((jakarta.servlet.ServletRequest) wrapped, (jakarta.servlet.ServletResponse) response);
                    return;
                }
            }
        }
        filterChain.doFilter(request, response);
    }
}
