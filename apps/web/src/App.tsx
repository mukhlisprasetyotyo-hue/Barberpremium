import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { DialogHost } from '@/components/ui/DialogHost';
import { ToastContainer } from '@/components/ui/Toast';
import { AppRoutes } from '@/routes';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
        <DialogHost />
        <ToastContainer />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
