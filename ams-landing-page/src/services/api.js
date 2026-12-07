// Centralized API client for AMS SaaS
const getBaseUrl = () => {
  let url = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000/api').trim().replace(/\/+$/, '');
  // If the URL does not end with /api, append it automatically
  if (!url.endsWith('/api')) {
    url = `${url}/api`;
  }
  return url;
};

const API_BASE_URL = getBaseUrl();

class ApiService {
  getToken() {
    return localStorage.getItem('ams_token');
  }

  setToken(token) {
    if (token) {
      localStorage.setItem('ams_token', token);
    } else {
      localStorage.removeItem('ams_token');
    }
  }

  async request(endpoint, options = {}) {
    const url = `${API_BASE_URL}${endpoint}`;
    const token = this.getToken();

    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    const config = {
      ...options,
      headers
    };

    if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
      config.body = JSON.stringify(options.body);
    }

    try {
      const response = await fetch(url, config);

      // Handle binary downloads (e.g., Excel export)
      if (options.isBlob) {
        if (!response.ok) {
          throw new Error(`Failed to download file (${response.status})`);
        }
        return await response.blob();
      }

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || data.message || `Request failed with status ${response.status}`);
      }

      return data;
    } catch (error) {
      console.error(`API Error on ${endpoint}:`, error);
      throw error;
    }
  }

  // Auth Endpoints
  register(data) {
    return this.request('/auth/register', { method: 'POST', body: data });
  }

  login(credentials) {
    return this.request('/auth/login', { method: 'POST', body: credentials });
  }

  getCurrentUser() {
    return this.request('/auth/me', { method: 'GET' });
  }

  // Students Endpoints
  getStudents(params = {}) {
    const query = typeof params === 'string' ? `branch_id=${encodeURIComponent(params)}` : new URLSearchParams(params).toString();
    return this.request(`/students${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  enrollStudent(data) {
    return this.request('/students/enroll', { method: 'POST', body: data });
  }

  deleteStudent(name) {
    return this.request(`/students/${encodeURIComponent(name)}`, { method: 'DELETE' });
  }

  // Kiosk Endpoint
  scanKiosk(imageData, studentName = '', coords = null) {
    const payload = { image: imageData };
    if (studentName) payload.student_name = studentName;
    if (coords && coords.latitude != null && coords.longitude != null) {
      payload.latitude = coords.latitude;
      payload.longitude = coords.longitude;
    }
    return this.request('/kiosk/scan', { method: 'POST', body: payload });
  }

  // Attendance Endpoints
  getTodayAttendance(params = {}) {
    const query = typeof params === 'string' ? `branch_id=${encodeURIComponent(params)}` : new URLSearchParams(params).toString();
    return this.request(`/attendance/today${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  forceCheckin(name, branchId = '') {
    const body = { name };
    if (branchId && branchId !== 'all') body.branch_id = branchId;
    return this.request('/attendance/force-checkin', { method: 'POST', body });
  }

  forceCheckout(name, branchId = '', extra = {}) {
    const body = { name, ...extra };
    if (branchId && branchId !== 'all') body.branch_id = branchId;
    return this.request('/attendance/force-checkout', { method: 'POST', body });
  }

  regularizeAttendance(payload) {
    return this.request('/attendance/regularize', { method: 'POST', body: payload });
  }

  getAttendanceHistory(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/attendance/history${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  async downloadExcel(month, year, branchId = '') {
    const token = this.getToken();
    const params = { month, year, token };
    if (branchId && branchId !== 'all') params.branch_id = branchId;
    const query = new URLSearchParams(params).toString();
    const blob = await this.request(`/attendance/export-excel?${query}`, { method: 'GET', isBlob: true });
    
    // Create direct browser download trigger
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `Attendance_${month}_${year}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(downloadUrl);
  }

  // Settings Endpoints
  getMyIp() {
    return this.request('/company/my-ip', { method: 'GET' });
  }

  getCompanySettings() {
    return this.request('/company/settings', { method: 'GET' });
  }

  updateCompanySettings(settings) {
    return this.request('/company/settings', { method: 'PUT', body: settings });
  }

  // Kiosk Settings Endpoints
  getKioskSettings() {
    return this.request('/company/kiosk-settings', { method: 'GET' });
  }

  updateKioskSettings(payload) {
    return this.request('/company/kiosk-settings', { method: 'POST', body: payload });
  }

  // Payroll Endpoints
  getPayrollMembers() {
    return this.request('/payroll/members', { method: 'GET' });
  }

  getPayrollAvailableUsers() {
    return this.request('/payroll/available-users', { method: 'GET' });
  }

  updateMemberSalary(userName, baseSalary, designation = 'Staff Member') {
    return this.request('/payroll/salary', {
      method: 'POST',
      body: { user_name: userName, base_salary: baseSalary, designation }
    });
  }

  deletePayrollMember(userName) {
    return this.request(`/payroll/salary/${encodeURIComponent(userName)}`, {
      method: 'DELETE'
    });
  }

  calculatePayroll(month, year, workingDays = 26) {
    const query = new URLSearchParams({ month, year, working_days: workingDays }).toString();
    return this.request(`/payroll/calculate?${query}`, { method: 'GET' });
  }

  finalizePayroll(payload) {
    return this.request('/payroll/finalize', {
      method: 'POST',
      body: payload
    });
  }

  getPayrollHistory() {
    return this.request('/payroll/history', { method: 'GET' });
  }

  getPayslip(userName, month, year) {
    const query = new URLSearchParams({ user_name: userName, month, year }).toString();
    return this.request(`/payroll/payslip?${query}`, { method: 'GET' });
  }

  // Email OTP Verification (Brevo)
  sendEmailOtp(payload) {
    return this.request('/auth/send-otp', { method: 'POST', body: payload });
  }

  verifyEmailOtp(payload) {
    return this.request('/auth/verify-otp', { method: 'POST', body: payload });
  }

  verifyBranchManagerEmail(payload) {
    return this.request('/branches/verify-manager-email', { method: 'POST', body: payload });
  }

  // Branch & Multi-Location Management
  getBranches() {
    return this.request('/branches', { method: 'GET' });
  }

  createBranch(payload) {
    return this.request('/branches', {
      method: 'POST',
      body: payload
    });
  }

  deleteBranch(branchId) {
    return this.request(`/branches/${encodeURIComponent(branchId)}`, {
      method: 'DELETE'
    });
  }

  // Employee / Student Member Portal Endpoints
  verifyMemberKiosk(payload) {
    return this.request('/auth/member-verify-kiosk', { method: 'POST', body: payload });
  }

  registerMember(payload) {
    return this.request('/auth/member-register', { method: 'POST', body: payload });
  }

  getMemberDashboard(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/member/dashboard${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  getMemberPayslips() {
    return this.request('/member/payslips', { method: 'GET' });
  }

  async downloadMemberExcel(month, year) {
    const token = this.getToken();
    const query = new URLSearchParams({ month, year, token }).toString();
    const blob = await this.request(`/member/export-excel?${query}`, { method: 'GET', isBlob: true });
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `My_Attendance_${month}_${year}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(downloadUrl);
  }
}

export const api = new ApiService();
export default api;

