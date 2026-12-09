import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('ams_token'));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const buildUserObject = (res) => ({
    username: res.username || res.user_name,
    user_name: res.user_name || res.username,
    email: res.email || res.details?.Email || '',
    email_verified: Boolean(res.email_verified ?? (res.details?.['Email Verified'] === 1)),
    role: res.role || res.details?.Role || 'company_admin',
    account_type: res.account_type || res.details?.['Account Type'] || (res.role === 'master_admin' ? 'multi_branch' : 'single'),
    organization_type: res.organization_type || res.details?.['Organization Type'] || 'corporate',
    attendance_mode: res.attendance_mode || res.details?.['Attendance Mode'] || 'daily_shift',
    parent_company_id: res.parent_company_id || res.details?.['Parent Company ID'] || null,
    branch_name: res.branch_name || res.details?.['Branch Name'] || '',
    is_first_login: Boolean(res.is_first_login ?? (res.details?.['Is First Login'] === 1)),
    has_biometrics: Boolean(res.has_biometrics),
    slug: res.slug || res.details?.Slug || '',
    kiosk_pin: res.kiosk_pin || res.details?.['Kiosk PIN'] || '',
    company_id: res.company_id,
    company_name: res.company_name,
    details: res.details
  });

  // Restore authenticated session on mount
  useEffect(() => {
    async function checkAuth() {
      const storedToken = localStorage.getItem('ams_token');
      if (storedToken) {
        try {
          const res = await api.getCurrentUser();
          setUser(buildUserObject(res));
          setToken(storedToken);
        } catch (err) {
          console.error("Session expired or invalid:", err);
          logout();
        }
      }
      setLoading(false);
    }
    checkAuth();
  }, []);

  const refreshUser = async () => {
    const storedToken = localStorage.getItem('ams_token');
    if (!storedToken) return null;
    try {
      const res = await api.getCurrentUser();
      const userObj = buildUserObject(res);
      setUser(userObj);
      return userObj;
    } catch (err) {
      console.warn("Could not refresh user profile:", err);
      return null;
    }
  };

  const login = async (username, password) => {
    setError(null);
    try {
      const data = await api.login({ username, password });
      api.setToken(data.token);
      setToken(data.token);
      const userObj = buildUserObject(data.user);
      setUser(userObj);
      return userObj;
    } catch (err) {
      setError(err.message || 'Login failed');
      throw err;
    }
  };

  const register = async (formData) => {
    setError(null);
    try {
      const data = await api.register(formData);
      api.setToken(data.token);
      setToken(data.token);
      const userObj = buildUserObject(data.user);
      setUser(userObj);
      return userObj;
    } catch (err) {
      setError(err.message || 'Registration failed');
      throw err;
    }
  };

  const setSessionFromResponse = (data) => {
    if (!data?.token || !data?.user) return null;
    api.setToken(data.token);
    setToken(data.token);
    const userObj = buildUserObject(data.user);
    setUser(userObj);
    return userObj;
  };

  const logout = () => {
    api.setToken(null);
    setToken(null);
    setUser(null);
    localStorage.removeItem('ams_token');
    localStorage.removeItem('ams_onboarding_step');
    localStorage.removeItem('ams_onboarding_org');
    localStorage.removeItem('ams_onboarding_structure');
    localStorage.removeItem('ams_onboarding_shift');
    localStorage.removeItem('ams_onboarding_geo');
    localStorage.removeItem('ams_onboarding_network');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        refreshUser,
        setSessionFromResponse,
        token,
        isAuthenticated: !!token && !!user,
        loading,
        error,
        login,
        register,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

