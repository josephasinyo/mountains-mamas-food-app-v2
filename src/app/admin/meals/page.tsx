export const dynamic = 'force-dynamic';

import { createAdminClient } from '@/lib/supabase/server';
import { MealsClient } from './MealsClient';

interface MealsPageProps {
    searchParams: Promise<{ company?: string }>;
}

export default async function MealsPage({ searchParams }: MealsPageProps) {
    const supabase = createAdminClient();
    const params = await searchParams;
    const initialCompanyId = params?.company || null;

    const [{ data: meals }, { data: companies }] = await Promise.all([
        supabase
            .from('meals')
            .select('*')
            .order('sort_order', { ascending: true }),
        supabase
            .from('tour_companies')
            .select('id, name, slug, status, company_app_config(use_custom_menu, allow_company_menu_editing)')
            .order('name', { ascending: true })
    ]);

    return (
        <MealsClient
            initialMeals={meals || []}
            companies={companies || []}
            initialCompanyId={initialCompanyId}
        />
    );
}
