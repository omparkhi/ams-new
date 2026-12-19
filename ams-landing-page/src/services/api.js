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

  deleteStudent(name, branchId = '', reason = '') {
    const params = new URLSearchParams();
    if (branchId) params.set('branch_id', branchId);
    if (reason) params.set('reason', reason);
    const qs = params.toString();
    return this.request(`/students/${encodeURIComponent(name)}${qs ? `?${qs}` : ''}`, { method: 'DELETE' });
  }

  getDeletionRequests(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/approvals/deletions${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  approveDeletionRequest(reqId, note = '') {
    return this.request(`/approvals/deletions/${reqId}/approve`, { method: 'POST', body: { note } });
  }

  rejectDeletionRequest(reqId, note = '') {
    return this.request(`/approvals/deletions/${reqId}/reject`, { method: 'POST', body: { note } });
  }

  cancelDeletionRequest(reqId) {
    return this.request(`/approvals/deletions/${reqId}`, { method: 'DELETE' });
  }

  // Kiosk Endpoint
  getLivenessChallenge(branchId = '') {
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    return this.request(`/kiosk/liveness-challenge${query}`, { method: 'GET' });
  }

  scanKiosk(imageData, studentName = '', coords = null, branchId = '', livenessData = null) {
    const payload = { image: imageData };
    if (studentName) payload.student_name = studentName;
    if (branchId) payload.branch_id = branchId;
    if (livenessData?.burstFrames?.length) {
      payload.burst_frames = livenessData.burstFrames;
    }
    if (livenessData?.challengeToken) {
      payload.challenge_token = livenessData.challengeToken;
    }
    if (coords && coords.latitude !== null && coords.latitude !== undefined && coords.longitude !== null && coords.longitude !== undefined) {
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

  getCompanySettings(branchId = '') {
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    return this.request(`/company/settings${query}`, { method: 'GET' });
  }

  updateCompanySettings(settings) {
    return this.request('/company/settings', { method: 'PUT', body: settings });
  }

  // Kiosk Settings Endpoints
  getKioskSettings(branchId = '') {
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    return this.request(`/company/kiosk-settings${query}`, { method: 'GET' });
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

  sendForgotPasswordOtp(payload) {
    return this.request('/auth/forgot-password/send-otp', { method: 'POST', body: payload });
  }

  resetPasswordWithOtp(payload) {
    return this.request('/auth/forgot-password/reset', { method: 'POST', body: payload });
  }

  changePassword(payload) {
    return this.request('/auth/change-password', { method: 'POST', body: payload });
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

  updateBranch(branchId, payload) {
    return this.request(`/branches/${encodeURIComponent(branchId)}`, {
      method: 'PUT',
      body: payload
    });
  }

  deleteBranch(branchId) {
    return this.request(`/branches/${encodeURIComponent(branchId)}`, {
      method: 'DELETE'
    });
  }

  activateBranchCredentials(branchId, payload) {
    return this.request(`/branches/${encodeURIComponent(branchId)}/credentials`, {
      method: 'POST',
      body: payload
    });
  }

  // College Department Hierarchy Management
  getDepartments() {
    return this.request('/departments', { method: 'GET' });
  }

  createDepartment(payload) {
    return this.request('/departments', {
      method: 'POST',
      body: payload
    });
  }

  quickLaunchDepartments(payload) {
    return this.request('/departments/quick-launch', {
      method: 'POST',
      body: payload
    });
  }

  updateDepartment(deptId, payload) {
    return this.request(`/departments/${deptId}`, {
      method: 'PUT',
      body: payload
    });
  }

  deleteDepartment(deptId, deleteClasses = false) {
    const query = deleteClasses ? '?delete_classes=1' : '';
    return this.request(`/departments/${deptId}${query}`, {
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

  // College Classroom / Subject-Wise Lecture Attendance Endpoints
  getClassroomSubjects(branchId = '') {
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    return this.request(`/classroom/subjects${query}`, { method: 'GET' });
  }

  saveClassroomSubjects(payload) {
    return this.request('/classroom/subjects', { method: 'POST', body: payload });
  }

  deleteClassroomSubject(subjectId) {
    return this.request(`/classroom/subjects/${subjectId}`, { method: 'DELETE' });
  }

  getActiveLecture(branchId = '') {
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    return this.request(`/classroom/sessions/active${query}`, { method: 'GET' });
  }

  startLecture(payload) {
    return this.request('/classroom/sessions/start', { method: 'POST', body: payload });
  }

  endLecture(payload = {}) {
    return this.request('/classroom/sessions/end', { method: 'POST', body: payload });
  }

  extendLectureBuffer(payload = {}) {
    return this.request('/classroom/sessions/extend', { method: 'POST', body: payload });
  }

  deleteLectureSession(sessionId) {
    return this.request(`/classroom/sessions/${sessionId}`, { method: 'DELETE' });
  }

  getLectureSessionRoster(sessionId) {
    return this.request(`/classroom/sessions/${sessionId}/roster`, { method: 'GET' });
  }

  manualAdjustLectureAttendance(payload) {
    return this.request('/classroom/attendance/manual', { method: 'POST', body: payload });
  }

  switchActiveLectureLocation(payload) {
    return this.request('/classroom/sessions/active/location', { method: 'PATCH', body: payload });
  }

  getClassroomLocations(branchId = '') {
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    return this.request(`/classroom/locations${query}`, { method: 'GET' });
  }

  saveClassroomLocation(payload) {
    return this.request('/classroom/locations', { method: 'POST', body: payload });
  }

  deleteClassroomLocation(locationId) {
    return this.request(`/classroom/locations/${locationId}`, { method: 'DELETE' });
  }

  getClassroomToday(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/classroom/attendance/today${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  getClassroomSummary(params = {}) {
    const query = new URLSearchParams(params).toString();
    return this.request(`/classroom/attendance/summary${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  async downloadClassroomExcel(branchId = '') {
    const token = this.getToken();
    const params = { token };
    if (branchId) params.branch_id = branchId;
    const query = new URLSearchParams(params).toString();
    const blob = await this.request(`/classroom/export-excel?${query}`, { method: 'GET', isBlob: true });
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = 'Classroom_Subject_Attendance.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(downloadUrl);
  }
}

export const api = new ApiService();
export default api;

