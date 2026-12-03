import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import LoginPage from '@/app/login/page';
import { AuthProvider } from '@/lib/auth-context';

function renderWithProviders(node: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>{node}</AuthProvider>
    </QueryClientProvider>
  );
}

describe('EduSphere Frontend Login & Validation', () => {
  it('renders login form and validates invalid email input', async () => {
    renderWithProviders(<LoginPage />);
    expect(screen.getByText('Sign in to EduSphere')).toBeInTheDocument();

    const emailInput = screen.getByLabelText(/Email address/i);
    const passwordInput = screen.getByLabelText(/Password/i);
    fireEvent.change(emailInput, { target: { value: 'not-an-email' } });
    fireEvent.change(passwordInput, { target: { value: '123' } });
    fireEvent.submit(emailInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByText(/Password must be at least 6 characters/i)).toBeInTheDocument();
    });
  });

  it('displays safe error banner when backend rejects credentials', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid email or password.' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    renderWithProviders(<LoginPage />);
    fireEvent.change(screen.getByLabelText(/Email address/i), { target: { value: 'wrong@edusphere.dev' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'WrongPassword1!' } });
    fireEvent.submit(screen.getByLabelText(/Email address/i).closest('form')!);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid email or password.');
    });

    vi.unstubAllGlobals();
  });
});
