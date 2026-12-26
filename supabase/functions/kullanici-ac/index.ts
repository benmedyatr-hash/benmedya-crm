// BenMedya CRM — kullanıcı açma (Supabase Edge Function: kullanici-ac)
// Dışarıdan üye olma kapalı olduğu için firma kullanıcılarını YALNIZ yönetici buradan açar.
// "Verify JWT" AÇIK kalır; oturumu ve yönetici yetkisini ayrıca bu dosya kendisi denetler.
const U = Deno.env.get('SUPABASE_URL')!;
const IZINLI = 'https://crm.benmedya.com';
const BASLIK = {
  'Access-Control-Allow-Origin': IZINLI,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
};
const yanit = (durum: number, g: unknown) => new Response(JSON.stringify(g), { status: durum, headers: BASLIK });

// Sunucu anahtarı ortamdan gelir, hiçbir yanıtta ve günlükte yer almaz
function sunucuBasligi(): Record<string, string> {
  const eski = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (eski) return { apikey: eski, Authorization: 'Bearer ' + eski };
  const yeni = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  if (!yeni.default) throw new Error('sunucu anahtari yok');
  return { apikey: yeni.default };
}

async function yoneticiMi(yetki: string, apikey: string) {
  const h = { apikey, Authorization: yetki };
  const k = await fetch(U + '/auth/v1/user', { headers: h });
  if (!k.ok) return false;
  const { id } = await k.json();
  if (!/^[0-9a-f-]{36}$/.test(id || '')) return false;
  // Kendi oturumuyla sorulur: satır güvenliği yalnız gerçek yöneticiye kendi satırını gösterir
  const y = await fetch(U + '/rest/v1/yoneticiler?select=user_id&user_id=eq.' + id, { headers: h });
  if (!y.ok) return false;
  const l = await y.json();
  return Array.isArray(l) && l.length === 1 && l[0].user_id === id;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASLIK });
  if (req.method !== 'POST') return yanit(405, { hata: 'Yalnız POST' });
  try {
    const yetki = req.headers.get('authorization') || '', apikey = req.headers.get('apikey') || '';
    if (!/^Bearer \S+$/.test(yetki) || !apikey || !(await yoneticiMi(yetki, apikey))) return yanit(403, { hata: 'Yetki yok' });
    const g = await req.json().catch(() => ({}));
    const eposta = String(g?.eposta ?? '').trim().toLowerCase(), sifre = String(g?.sifre ?? '');
    if (eposta.length > 254 || !/^\S+@\S+\.\S+$/.test(eposta)) return yanit(400, { hata: 'Geçerli bir e-posta yazın.' });
    if (sifre.length < 8 || sifre.length > 72) return yanit(400, { hata: 'Şifre 8 ile 72 karakter arasında olsun.' });
    const r = await fetch(U + '/auth/v1/admin/users', {
      method: 'POST',
      headers: { ...sunucuBasligi(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: eposta, password: sifre, email_confirm: true }),
    });
    if (r.ok) return yanit(200, { yeni: true });
    const h = await r.json().catch(() => ({}));
    const kod = h.error_code || h.code || '';
    if (kod === 'email_exists' || kod === 'user_already_exists') return yanit(200, { yeni: false });
    console.error('kullanici acilamadi', r.status, kod);
    if (kod === 'weak_password') return yanit(400, { hata: 'Şifre çok zayıf, daha güçlü bir şifre yazın.' });
    return yanit(502, { hata: 'Kullanıcı açılamadı, tekrar deneyin.' });
  } catch (e) {
    console.error('kullanici-ac', (e as Error).message);
    return yanit(500, { hata: 'Kullanıcı açılamadı, tekrar deneyin.' });
  }
});
