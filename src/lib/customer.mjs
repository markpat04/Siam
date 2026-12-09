import { createClient } from '@supabase/supabase-js';

let clientPromise;
export function customerClient() {
  clientPromise ??= fetch('/api/customer/config')
    .then(async response => {
      if (!response.ok) throw new Error('Customer sign-in unavailable');
      const { url, key } = await response.json();
      return createClient(url, key, { auth: { storageKey: 'siam-customer', detectSessionInUrl: true } });
    })
    .catch(error => {
      clientPromise = undefined;
      throw error;
    });
  return clientPromise;
}
