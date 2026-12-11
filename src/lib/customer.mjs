import { createClient } from '@supabase/supabase-js';

let configPromise;
export function customerConfig() {
  configPromise ??= fetch('/api/customer/config')
    .then(async response => {
      if (!response.ok) throw new Error('Customer sign-in unavailable');
      return response.json();
    })
    .catch(error => {
      configPromise = undefined;
      throw error;
    });
  return configPromise;
}

let clientPromise;
export function customerClient() {
  clientPromise ??= customerConfig()
    .then(({ url, key }) => createClient(url, key, { auth: { storageKey: 'siam-customer', detectSessionInUrl: true } }))
    .catch(error => {
      clientPromise = undefined;
      throw error;
    });
  return clientPromise;
}
