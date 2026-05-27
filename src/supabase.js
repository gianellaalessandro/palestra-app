import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://jzqiatlgelpdjrbklfvb.supabase.co';
const supabaseKey = 'sb_publishable_Vuw2pbCSh77HS9KdoHokaA_KWWGXzJC';

export const supabase = createClient(supabaseUrl, supabaseKey);
