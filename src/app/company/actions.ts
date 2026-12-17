'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/supabase/activity-log';
import { sendAdminCustomMealRequestEmail } from '@/lib/brevo';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import crypto from 'crypto';


export async function getCompanyId() {
    const supabase = await createClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) throw new Error('Not authenticated');
    
    // Check if user is admin
    const isAdmin = user.user_metadata?.role?.toLowerCase() === 'admin' || user.email?.toLowerCase() === 'mountainmamascafe@gmail.com';
    if (isAdmin) {
        const cookieStore = await cookies();
        const impersonateId = cookieStore.get('impersonate_company_id')?.value;
        if (impersonateId) return impersonateId;

        const { data: companies } = await supabase.from('tour_companies').select('id').limit(1);
        if (companies && companies.length > 0) return companies[0].id;
    }

    const companyId = user.user_metadata?.company_id;
    if (!companyId) throw new Error('Company ID not found in user metadata. Please ensure this user is linked to a tour company.');
    
    return companyId;
}

export async function getImpersonationStatus() {
    try {
        const supabase = await createClient();
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError || !user) return { isImpersonating: false };

        const isAdmin = user.user_metadata?.role?.toLowerCase() === 'admin' || user.email?.toLowerCase() === 'mountainmamascafe@gmail.com';
        if (!isAdmin) return { isImpersonating: false };

        const cookieStore = await cookies();
        const impersonateId = cookieStore.get('impersonate_company_id')?.value;
        if (!impersonateId) return { isImpersonating: false };

        // Fetch company name
        const { data: company } = await supabase
            .from('tour_companies')
            .select('name')
            .eq('id', impersonateId)
            .single();

        return {
            isImpersonating: true,
            companyName: company?.name || 'Unknown Company',
            companyId: impersonateId
        };
    } catch {
        return { isImpersonating: false };
    }
}


export async function getCompanyDashboardData() {
    try {
        const companyId = await getCompanyId();
        const supabase = createAdminClient();

        // Check if current user is staff with restricted page permissions
        const supabaseUserClient = await createClient();
        const { data: { user } } = await supabaseUserClient.auth.getUser();

        const isStaff = user?.user_metadata?.role === 'company_staff' || (user?.user_metadata?.role === 'staff' && user?.user_metadata?.company_id);
        const accessiblePages: string[] = user?.user_metadata?.accessible_pages || [];
        const canAccessInvoices = !isStaff || accessiblePages.includes('/company/invoices');

        // Get orders for this company
        const { data: orders, error } = await supabase
            .from('orders')
            .select('*, order_items(*)')
            .eq('company_id', companyId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Calculate stats
        const now = new Date();
        const todayStr = now.toISOString().split('T')[0];
        
        const todayOrders = (orders || []).filter((o: any) => o.tour_date === todayStr);
        const pendingOrders = (orders || []).filter((o: any) => o.status === 'pending');
        
        const totalLunches = (orders || []).reduce((sum: number, o: any) => sum + (o.order_items?.reduce((s: number, item: any) => s + (item.quantity || 1), 0) || 0), 0);
        const todayLunches = todayOrders.reduce((sum: number, o: any) => sum + (o.order_items?.reduce((s: number, item: any) => s + (item.quantity || 1), 0) || 0), 0);
        const pendingLunches = pendingOrders.reduce((sum: number, o: any) => sum + (o.order_items?.reduce((s: number, item: any) => s + (item.quantity || 1), 0) || 0), 0);

        // Get pending/unpaid invoices for this company only if user has permission
        let pendingInvoices: any[] = [];
        if (canAccessInvoices) {
            const { data } = await supabase
                .from('invoices')
                .select('*')
                .eq('company_id', companyId)
                .in('status', ['sent', 'overdue'])
                .order('created_at', { ascending: false });
            pendingInvoices = data || [];
        }

        return {
            success: true,
            stats: {
                totalLunches,
                todayLunches,
                pendingLunches
            },
            recentOrders: (orders || []).slice(0, 5),
            pendingInvoices,
            canAccessInvoices
        };
    } catch (error: any) {
        console.error('Error fetching dashboard data:', error);
        return { success: false, error: error.message, pendingInvoices: [], canAccessInvoices: false };
    }
}

export async function getCompanyOrderHistory() {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();

        const { data: orders, error } = await supabase
            .from('orders')
            .select('*, order_items(*)')
            .eq('company_id', companyId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        return {
            success: true,
            orders
        };
    } catch (error: any) {
        console.error('Error fetching order history:', error);
        return { success: false, error: error.message };
    }
}

export async function getCompanyMenuSelections() {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();

        // Get this company's config first to determine Master vs Specialty Menu
        const { data: config } = await supabase
            .from('company_app_config')
            .select('*')
            .eq('company_id', companyId)
            .single();

        const useCustomMenu = Boolean(config?.use_custom_menu);

        // Get active meals scoped to either this company's Specialty Menu or the Master Menu
        let mealsQuery = supabase
            .from('meals')
            .select('*')
            .order('sort_order', { ascending: true });

        mealsQuery = useCustomMenu
            ? mealsQuery.eq('company_id', companyId)
            : mealsQuery.is('company_id', null).eq('is_active', true);

        const [{ data: rawMeals, error: mealsError }, { data: selections, error: selectionsError }] = await Promise.all([
            mealsQuery,
            supabase
                .from('company_menu_selections')
                .select('*')
                .eq('company_id', companyId)
                .order('sort_order', { ascending: true })
        ]);

        if (mealsError) throw mealsError;
        if (selectionsError) throw selectionsError;

        const allMeals = useCustomMenu
            ? (rawMeals || []).filter((m: any) =>
                m.approval_status === 'pending' ||
                m.approval_status === 'rejected' ||
                m.is_active
            )
            : (rawMeals || []);

        return {
            success: true,
            meals: allMeals || [],
            selections: selections || [],
            config: config || {}
        };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function updateMenuSortOrder(mealId: string, newOrder: number) {
    try {
        const companyId = await getCompanyId();
        const supabase = await createAdminClient();
        
        const { data: existing } = await supabase
            .from('company_menu_selections')
            .select('id')
            .eq('company_id', companyId)
            .eq('meal_id', mealId)
            .single();

        if (existing) {
            const { error } = await supabase
                .from('company_menu_selections')
                .update({ sort_order: newOrder })
                .eq('id', existing.id);
            if (error) throw error;
        } else {
            const { error } = await supabase
                .from('company_menu_selections')
                .insert({
                    company_id: companyId,
                    meal_id: mealId,
                    sort_order: newOrder,
                    is_selected: true
                });
            if (error) throw error;
        }

        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function toggleMenuSelection(mealId: string, isSelected: boolean) {
    try {
        const companyId = await getCompanyId();
        const supabase = await createAdminClient(); // Use admin to handle potential RLS complexities for now

        if (isSelected) {
            const { data: mealRow } = await supabase
                .from('meals')
                .select('approval_status')
                .eq('id', mealId)
                .single();

            if (mealRow?.approval_status === 'pending' || mealRow?.approval_status === 'rejected') {
                return { success: false, error: 'This custom meal must be approved by Mountain Mama\'s Café before it can be enabled.' };
            }
        }

        if (isSelected) {
            // Check if already exists
            const { data: existing } = await supabase
                .from('company_menu_selections')
                .select('*')
                .eq('company_id', companyId)
                .eq('meal_id', mealId)
                .single();

            if (existing) {
                await supabase
                    .from('company_menu_selections')
                    .update({ is_selected: true })
                    .eq('id', existing.id);
            } else {
                await supabase
                    .from('company_menu_selections')
                    .insert({
                        company_id: companyId,
                        meal_id: mealId,
                        is_selected: true
                    });
            }
        } else {
            await supabase
                .from('company_menu_selections')
                .update({ is_selected: false })
                .eq('company_id', companyId)
                .eq('meal_id', mealId);
        }

        await logActivity({
            action: isSelected ? 'menu_item_enabled' : 'menu_item_disabled',
            entityType: 'config',
            entityId: mealId,
            details: { company_id: companyId }
        });

        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function getCompanyAppConfig() {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();

        const { data: config, error } = await supabase
            .from('company_app_config')
            .select('*, tour_companies(slug, default_slug, generic_slug)')
            .eq('company_id', companyId)
            .single();

        if (error) throw error;

        return { success: true, config };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function getActiveMasterMealTypes(): Promise<string[]> {
    try {
        const supabase = await createClient();
        const { data: activeMeals, error } = await supabase
            .from('meals')
            .select('meal_type')
            .is('company_id', null)
            .eq('is_active', true);

        if (error || !activeMeals) return ['lunch'];

        const activeTypes = Array.from<string>(
            new Set(
                activeMeals
                    .map((m: any) => (m.meal_type || 'lunch') as string)
                    .filter(Boolean)
            )
        );

        return activeTypes.length > 0 ? activeTypes : ['lunch'];
    } catch {
        return ['lunch'];
    }
}

export async function updateAppConfig(updates: any) {
    try {
        const companyId = await getCompanyId();
        const supabase = await createAdminClient();

        const { error } = await supabase
            .from('company_app_config')
            .update(updates)
            .eq('company_id', companyId);

        if (error) throw error;

        // Automatically swap active slug when branding option changes
        if (updates.use_mountain_mamas_branding !== undefined) {
            const { data: company, error: fetchError } = await supabase
                .from('tour_companies')
                .select('default_slug, generic_slug')
                .eq('id', companyId)
                .single();

            if (!fetchError && company) {
                const activeSlug = updates.use_mountain_mamas_branding
                    ? (company.generic_slug || 'lunches-' + companyId.substring(0, 4))
                    : (company.default_slug || 'company-slug');
                
                const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

                await supabase
                    .from('tour_companies')
                    .update({
                        slug: activeSlug,
                        order_link: `${baseUrl}/${activeSlug}`
                    })
                    .eq('id', companyId);
            }
        }

        // Ensure non-lunch meals are explicitly deactivated by default if missing from selections
        if (updates.allowed_meal_types && Array.isArray(updates.allowed_meal_types)) {
            const { data: nonLunchMeals } = await supabase
                .from('meals')
                .select('id, meal_type, sort_order')
                .is('company_id', null)
                .neq('meal_type', 'lunch');

            if (nonLunchMeals && nonLunchMeals.length > 0) {
                const { data: existingSelections } = await supabase
                    .from('company_menu_selections')
                    .select('meal_id')
                    .eq('company_id', companyId);

                const existingMealIds = new Set((existingSelections || []).map((s: any) => s.meal_id));
                const missingSelections = nonLunchMeals
                    .filter((m: any) => !existingMealIds.has(m.id))
                    .map((m: any) => ({
                        company_id: companyId,
                        meal_id: m.id,
                        is_selected: false,
                        sort_order: m.sort_order || 0
                    }));

                if (missingSelections.length > 0) {
                    await supabase.from('company_menu_selections').insert(missingSelections);
                }
            }
        }

        await logActivity({
            action: 'app_config_updated',
            entityType: 'config',
            entityId: companyId,
            details: updates
        });

        revalidatePath('/company/settings');
        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function getGlobalSettings() {
    try {
        const supabase = await createClient();
        const { data: settings, error } = await supabase
            .from('app_settings')
            .select('*')
            .eq('id', '00000000-0000-0000-0000-000000000001')
            .single();
            
        if (error) throw error;
        return { success: true, settings };
    } catch (error: any) {
        console.error('Error fetching global settings:', error);
        return { success: false, error: error.message };
    }
}

export async function getSession() {
    try {
        const supabase = await createClient();
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return null;
        return { 
            companyName: session.user.user_metadata?.company_name || 'Company', 
            email: session.user.email 
        };
    } catch {
        return null;
    }
}

export async function updateCompanyOrderStatus(orderId: string, status: string) {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();
        
        // Verify ownership and status
        const { data: order } = await supabase.from('orders').select('company_id, status').eq('id', orderId).single();
        if (!order || order.company_id !== companyId) throw new Error('Unauthorized');
        if (order.status === 'fulfilled') throw new Error('Fulfilled orders cannot be modified.');

        const updates: Record<string, string> = { status };
        if (status === 'fulfilled') updates.fulfilled_at = new Date().toISOString();

        const { error } = await supabase.from('orders').update(updates).eq('id', orderId);
        if (error) throw error;

        await logActivity({ userRole: 'company', action: `order_${status}`, entityType: 'order', entityId: orderId });
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function deleteCompanyOrder(orderId: string) {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();

        // Verify ownership and status
        const { data: order } = await supabase.from('orders').select('company_id, status').eq('id', orderId).single();
        if (!order || order.company_id !== companyId) throw new Error('Unauthorized');
        if (order.status === 'fulfilled') throw new Error('Fulfilled orders cannot be deleted.');

        // Delete order items first
        await supabase.from('order_items').delete().eq('order_id', orderId);
        
        const { error } = await supabase.from('orders').delete().eq('id', orderId);
        if (error) throw error;

        await logActivity({ userRole: 'company', action: 'order_deleted', entityType: 'order', entityId: orderId });
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function getCompanyFormFields() {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();

        // Get global field definitions
        const { data: globalFields, error: globalError } = await supabase
            .from('form_field_definitions')
            .select('*')
            .eq('is_active', true);
        
        if (globalError) throw globalError;

        // Get company-specific overrides
        const { data: companyFields, error: companyError } = await supabase
            .from('company_form_fields')
            .select('*')
            .eq('company_id', companyId);

        if (companyError) throw companyError;

        return { 
            success: true, 
            globalFields, 
            companyFields: companyFields || [] 
        };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function updateCompanyFormField(fieldId: string, updates: { is_enabled?: boolean, sort_order?: number }) {
    try {
        const companyId = await getCompanyId();
        const supabase = await createAdminClient();

        const { error } = await supabase
            .from('company_form_fields')
            .upsert({
                company_id: companyId,
                field_id: fieldId,
                ...updates
            }, {
                onConflict: 'company_id,field_id'
            });

        if (error) throw error;

        revalidatePath('/company/settings');
        revalidatePath('/', 'layout');
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
}

export async function exitImpersonating() {
    try {
        const cookieStore = await cookies();
        cookieStore.delete('impersonate_company_id');
        return { success: true };
    } catch (e: any) {
        console.error('[exitImpersonating] Error:', e);
        return { success: false, error: e.message || String(e) };
    }
}

export async function completeForcedPasswordChange() {
    try {
        const supabase = await createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error('Not authenticated');

        const adminSupabase = await createAdminClient();
        
        // Update user metadata in Supabase Auth (for staff members)
        await adminSupabase.auth.admin.updateUserById(user.id, {
            user_metadata: {
                ...user.user_metadata,
                needs_password_change: false
            }
        });

        // Also update tour_companies table if it's a primary company account
        if (user.email) {
            await adminSupabase
                .from('tour_companies')
                .update({ needs_password_change: false })
                .eq('email', user.email);
        }

        return { success: true };
    } catch (error: any) {
        console.error('Error completing forced password change:', error);
        return { success: false, error: error.message };
    }
}

export async function getPaginatedCompanyOrders(filters: {
    page: number;
    limit: number;
    searchTerm?: string;
    dateFilterMode: 'tour' | 'order';
    startDate?: string;
    endDate?: string;
    status?: string;
}) {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();
        const offset = (filters.page - 1) * filters.limit;

        let query = supabase
            .from('orders')
            .select('*, order_items(*), order_change_requests(*)', { count: 'exact' })
            .eq('company_id', companyId)
            .order('created_at', { ascending: false });

        if (filters.status) {
            if (filters.status === 'pending_request') {
                query = query.or('status.eq.pending_request,and(status.eq.pending,custom_fields->is_approved.eq.false)');
            } else if (filters.status === 'pending') {
                query = query.or('status.eq.pending,status.eq.pending_request');
            } else {
                query = query.eq('status', filters.status);
            }
        }

        // Apply date range
        const dateField = filters.dateFilterMode === 'tour' ? 'tour_date' : 'created_at';
        if (filters.startDate) {
            const val = filters.dateFilterMode === 'tour' ? filters.startDate : `${filters.startDate}T00:00:00.000Z`;
            query = query.gte(dateField, val);
        }
        if (filters.endDate) {
            const val = filters.dateFilterMode === 'tour' ? filters.endDate : `${filters.endDate}T23:59:59.999Z`;
            query = query.lte(dateField, val);
        }

        // Apply search term
        if (filters.searchTerm && filters.searchTerm.trim() !== '') {
            const term = filters.searchTerm.trim();
            // Search order items for matches
            const { data: matchedItems } = await supabase
                .from('order_items')
                .select('order_id')
                .or(`meal_name.ilike.%${term}%,guest_name.ilike.%${term}%,box_type.ilike.%${term}%,customizations.ilike.%${term}%`);

            const orderIdsFromItems = Array.from(new Set((matchedItems || []).map((i: any) => i.order_id).filter(Boolean)));

            // Construct OR query for order details
            let orQuery = `customer_name.ilike.%${term}%,guide_name.ilike.%${term}%,notes.ilike.%${term}%`;
            
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(term);
            if (isUuid) {
                orQuery += `,id.eq.${term}`;
            }

            if (orderIdsFromItems.length > 0) {
                orQuery += `,id.in.(${orderIdsFromItems.map((id: any) => `"${id}"`).join(',')})`;
            }

            query = query.or(orQuery);
        }

        const { data: orders, count, error } = await query.range(offset, offset + filters.limit - 1);
        if (error) throw error;

        // Apply filters to stats query to compute full aggregated stats
        let statsQuery = supabase
            .from('orders')
            .select('*, order_items(*), order_change_requests(*)')
            .eq('company_id', companyId)
            .order('created_at', { ascending: false });

        if (filters.status) {
            if (filters.status === 'pending_request') {
                statsQuery = statsQuery.or('status.eq.pending_request,and(status.eq.pending,custom_fields->is_approved.eq.false)');
            } else if (filters.status === 'pending') {
                statsQuery = statsQuery.or('status.eq.pending,status.eq.pending_request');
            } else {
                statsQuery = statsQuery.eq('status', filters.status);
            }
        }
        if (filters.startDate) {
            const val = filters.dateFilterMode === 'tour' ? filters.startDate : `${filters.startDate}T00:00:00.000Z`;
            statsQuery = statsQuery.gte(dateField, val);
        }
        if (filters.endDate) {
            const val = filters.dateFilterMode === 'tour' ? filters.endDate : `${filters.endDate}T23:59:59.999Z`;
            statsQuery = statsQuery.lte(dateField, val);
        }
        if (filters.searchTerm && filters.searchTerm.trim() !== '') {
            const term = filters.searchTerm.trim();
            const { data: matchedItems } = await supabase
                .from('order_items')
                .select('order_id')
                .or(`meal_name.ilike.%${term}%,guest_name.ilike.%${term}%,box_type.ilike.%${term}%,customizations.ilike.%${term}%`);

            const orderIdsFromItems = Array.from(new Set((matchedItems || []).map((i: any) => i.order_id).filter(Boolean)));

            let orQuery = `customer_name.ilike.%${term}%,guide_name.ilike.%${term}%,notes.ilike.%${term}%`;
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(term);
            if (isUuid) {
                orQuery += `,id.eq.${term}`;
            }

            if (orderIdsFromItems.length > 0) {
                orQuery += `,id.in.(${orderIdsFromItems.map((id: any) => `"${id}"`).join(',')})`;
            }

            statsQuery = statsQuery.or(orQuery);
        }

        const { data: statsData } = await statsQuery;
        const statsOrders = statsData || [];
        const pendingCount = statsOrders.filter((o: any) => o.status === 'pending').length;
        const totalLunches = statsOrders.reduce((sum: number, o: any) => {
            return sum + (o.order_items?.reduce((s: number, item: any) => s + (item.quantity || 1), 0) || 0);
        }, 0);

        return {
            success: true,
            orders: orders || [],
            totalCount: count || 0,
            totalLunches,
            pendingCount,
            statsOrders: statsOrders || []
        };
    } catch (e: any) {
        console.error('Error fetching paginated company orders:', e);
        return { success: false, error: e.message || String(e), orders: [], totalCount: 0, totalLunches: 0, pendingCount: 0 };
    }
}

export async function getCompanyIngredients() {
    try {
        const companyId = await getCompanyId();
        const supabase = await createClient();

        // Get all active ingredients from master list
        const { data: allIngredients, error: ingError } = await supabase
            .from('ingredients')
            .select('*')
            .eq('is_active', true)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true });

        if (ingError) throw ingError;

        // Get company config for curated meal_page_options
        const { data: config, error: configError } = await supabase
            .from('company_app_config')
            .select('meal_page_options')
            .eq('company_id', companyId)
            .single();

        let mealPageOptions = config?.meal_page_options;
        if (typeof mealPageOptions === 'string') {
            try { mealPageOptions = JSON.parse(mealPageOptions); } catch { mealPageOptions = {}; }
        }

        return {
            success: true,
            ingredients: (allIngredients || []) as any[],
            mealPageOptions: mealPageOptions || { breads: [], cookies: [] }
        };
    } catch (error: any) {
        console.error('Error fetching company ingredients:', error);
        return { 
            success: false, 
            error: error.message, 
            ingredients: [], 
            mealPageOptions: { breads: [], cookies: [] } 
        };
    }
}

export async function updateCompanyIngredientsConfig(mealPageOptions: { breads: string[]; cookies: string[] }) {
    try {
        const companyId = await getCompanyId();
        const supabase = createAdminClient();

        const { error } = await supabase
            .from('company_app_config')
            .update({ meal_page_options: mealPageOptions })
            .eq('company_id', companyId);

        if (error) throw error;

        await logActivity({
            action: 'company_ingredients_updated',
            entityType: 'config',
            entityId: companyId,
            details: {
                breads_count: mealPageOptions.breads?.length || 0,
                cookies_count: mealPageOptions.cookies?.length || 0
            }
        });

        revalidatePath('/company/ingredients');
        revalidatePath('/company/settings');
        revalidatePath('/', 'layout');
        return { success: true };
    } catch (error: any) {
        console.error('Error updating company ingredients config:', error);
        return { success: false, error: error.message };
    }
}

async function uploadCompanyMealImage(supabase: any, file: File | null, prefix: string): Promise<string | null> {
    if (!file || file.size === 0) return null;
    const ext = file.name.split('.').pop() || 'webp';
    const fileName = `${prefix}-${crypto.randomUUID()}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    const { data, error } = await supabase.storage
        .from('meal-images')
        .upload(fileName, buffer, { contentType: file.type });
    if (error) throw error;
    const { data: { publicUrl } } = supabase.storage.from('meal-images').getPublicUrl(data.path);
    return publicUrl;
}

export async function createCompanySpecialtyMeal(formData: FormData) {
    try {
        const companyId = await getCompanyId();
        const supabase = createAdminClient();

        const { data: config } = await supabase
            .from('company_app_config')
            .select('use_custom_menu, allow_company_menu_editing')
            .eq('company_id', companyId)
            .single();

        if (!config?.use_custom_menu || !config?.allow_company_menu_editing) {
            return { success: false, error: 'Self-service menu editing is not enabled for your account.' };
        }

        const name = (formData.get('name') as string || '').trim();
        const description = (formData.get('description') as string || '').trim();
        const meal_type = (formData.get('meal_type') as string) || 'lunch';
        const category = (formData.get('category') as string) || (meal_type !== 'lunch' ? meal_type : 'sandwich');
        const lunch_package = (formData.get('lunch_package') as string) || 'box';
        const allow_split_box = formData.get('allow_split_box') === 'true';
        const box_includes = (formData.get('box_includes') as string || '').trim();
        const junior_box_includes = (formData.get('junior_box_includes') as string || '').trim();

        if (!name) return { success: false, error: 'Meal name is required.' };

        let allergens: string[] = [];
        const allergensRaw = formData.get('allergens');
        if (typeof allergensRaw === 'string' && allergensRaw.trim()) {
            try {
                const parsed = JSON.parse(allergensRaw);
                if (Array.isArray(parsed)) allergens = parsed;
            } catch {
                allergens = allergensRaw.split(',').map(s => s.trim()).filter(Boolean);
            }
        }

        const imageFile = formData.get('image_file') as File | null;
        const standardImageFile = formData.get('standard_image_file') as File | null;
        const juniorImageFile = formData.get('junior_image_file') as File | null;

        const image_url = (await uploadCompanyMealImage(supabase, imageFile, 'main')) || (formData.get('image_url') as string) || '';
        const box_lunch_image_url = (await uploadCompanyMealImage(supabase, standardImageFile, 'std')) || (formData.get('standard_image_url') as string) || '';
        const junior_box_lunch_image_url = (await uploadCompanyMealImage(supabase, juniorImageFile, 'jr')) || (formData.get('junior_image_url') as string) || '';

        const { data: existingMeals } = await supabase
            .from('meals')
            .select('sort_order')
            .eq('company_id', companyId);

        const nextSortOrder = (existingMeals || []).reduce((max: number, m: any) => Math.max(max, m.sort_order || 0), 0) + 1;

        const insertPayload: any = {
            name,
            description,
            price: 19,
            junior_price: meal_type === 'lunch' ? 17.5 : null,
            sandwich_price: meal_type === 'lunch' && category === 'sandwich' ? 14.5 : null,
            box_includes: meal_type === 'lunch' ? box_includes : null,
            junior_box_includes: meal_type === 'lunch' ? junior_box_includes : null,
            category,
            meal_type,
            lunch_package: meal_type === 'lunch' ? lunch_package : null,
            allow_split_box: meal_type === 'lunch' ? allow_split_box : false,
            allergens,
            is_active: false,
            approval_status: 'pending',
            rejection_reason: null,
            sort_order: nextSortOrder,
            image_url,
            box_lunch_image_url: meal_type === 'lunch' ? box_lunch_image_url : null,
            junior_box_lunch_image_url: meal_type === 'lunch' ? junior_box_lunch_image_url : null,
            sandwich_image_url: null,
            company_id: companyId,
        };

        const { data, error } = await supabase
            .from('meals')
            .insert(insertPayload)
            .select()
            .single();

        if (error) return { success: false, error: error.message };

        await supabase.from('company_menu_selections').upsert({
            company_id: companyId,
            meal_id: data.id,
            is_selected: false,
            sort_order: nextSortOrder,
        }, { onConflict: 'company_id,meal_id' });

        try {
            const { data: companyInfo } = await supabase
                .from('tour_companies')
                .select('name')
                .eq('id', companyId)
                .single();

            await sendAdminCustomMealRequestEmail(
                companyInfo?.name || 'Tour Company',
                companyId,
                {
                    name: data.name,
                    meal_type: data.meal_type,
                    category: data.category,
                    description: data.description,
                    box_includes: data.box_includes,
                }
            );
        } catch (emailErr) {
            console.error('Failed to send admin meal request email:', emailErr);
        }

        await logActivity({
            userRole: 'company',
            action: 'company_specialty_meal_requested',
            entityType: 'meal',
            entityId: data.id,
            details: { company_id: companyId, name },
        });

        revalidatePath('/admin');
        revalidatePath('/company/menu');
        revalidatePath('/admin/meals');
        revalidatePath('/', 'layout');

        return { success: true, data };
    } catch (error: any) {
        console.error('Error creating company specialty meal:', error);
        return { success: false, error: error.message || 'Failed to create meal' };
    }
}

export async function updateCompanySpecialtyMeal(mealId: string, formData: FormData) {
    try {
        const companyId = await getCompanyId();
        const supabase = createAdminClient();

        const [{ data: config }, { data: existingMeal }] = await Promise.all([
            supabase
                .from('company_app_config')
                .select('use_custom_menu, allow_company_menu_editing')
                .eq('company_id', companyId)
                .single(),
            supabase
                .from('meals')
                .select('*')
                .eq('id', mealId)
                .single()
        ]);

        if (!config?.use_custom_menu || !config?.allow_company_menu_editing) {
            return { success: false, error: 'Self-service menu editing is not enabled for your account.' };
        }

        if (!existingMeal || existingMeal.company_id !== companyId) {
            return { success: false, error: 'Unauthorized: You can only edit your own specialty menu items.' };
        }

        const name = (formData.get('name') as string || '').trim();
        const description = (formData.get('description') as string || '').trim();
        const meal_type = (formData.get('meal_type') as string) || existingMeal.meal_type || 'lunch';
        const category = (formData.get('category') as string) || existingMeal.category || 'sandwich';
        const lunch_package = (formData.get('lunch_package') as string) || existingMeal.lunch_package || 'box';
        const allow_split_box = formData.get('allow_split_box') === 'true';
        const box_includes = (formData.get('box_includes') as string || '').trim();
        const junior_box_includes = (formData.get('junior_box_includes') as string || '').trim();

        if (!name) return { success: false, error: 'Meal name is required.' };

        let allergens: string[] = [];
        const allergensRaw = formData.get('allergens');
        if (typeof allergensRaw === 'string' && allergensRaw.trim()) {
            try {
                const parsed = JSON.parse(allergensRaw);
                if (Array.isArray(parsed)) allergens = parsed;
            } catch {
                allergens = allergensRaw.split(',').map(s => s.trim()).filter(Boolean);
            }
        }

        const imageFile = formData.get('image_file') as File | null;
        const standardImageFile = formData.get('standard_image_file') as File | null;
        const juniorImageFile = formData.get('junior_image_file') as File | null;

        const image_url = (await uploadCompanyMealImage(supabase, imageFile, 'main')) ?? ((formData.get('image_url') as string) || existingMeal.image_url || '');
        const box_lunch_image_url = (await uploadCompanyMealImage(supabase, standardImageFile, 'std')) ?? ((formData.get('standard_image_url') as string) || existingMeal.box_lunch_image_url || '');
        const junior_box_lunch_image_url = (await uploadCompanyMealImage(supabase, juniorImageFile, 'jr')) ?? ((formData.get('junior_image_url') as string) || existingMeal.junior_box_lunch_image_url || '');

        // Pricing fields remain Admin-managed (preserved from existingMeal)
        const updates: any = {
            name,
            description,
            category,
            meal_type,
            lunch_package: meal_type === 'lunch' ? lunch_package : null,
            allow_split_box: meal_type === 'lunch' ? allow_split_box : false,
            allergens,
            box_includes: meal_type === 'lunch' ? box_includes : null,
            junior_box_includes: meal_type === 'lunch' ? junior_box_includes : null,
            image_url,
            box_lunch_image_url: meal_type === 'lunch' ? box_lunch_image_url : null,
            junior_box_lunch_image_url: meal_type === 'lunch' ? junior_box_lunch_image_url : null,
        };

        const { data, error } = await supabase
            .from('meals')
            .update(updates)
            .eq('id', mealId)
            .eq('company_id', companyId)
            .select()
            .single();

        if (error) return { success: false, error: error.message };

        await logActivity({
            userRole: 'company',
            action: 'company_specialty_meal_updated',
            entityType: 'meal',
            entityId: mealId,
            details: { company_id: companyId, name },
        });

        revalidatePath('/company/menu');
        revalidatePath('/admin/meals');
        revalidatePath('/', 'layout');

        return { success: true, data };
    } catch (error: any) {
        console.error('Error updating company specialty meal:', error);
        return { success: false, error: error.message || 'Failed to update meal' };
    }
}

export async function deleteCompanySpecialtyMeal(mealId: string) {
    try {
        const companyId = await getCompanyId();
        const supabase = createAdminClient();

        const [{ data: config }, { data: existingMeal }] = await Promise.all([
            supabase
                .from('company_app_config')
                .select('use_custom_menu, allow_company_menu_editing')
                .eq('company_id', companyId)
                .single(),
            supabase
                .from('meals')
                .select('id, name, company_id')
                .eq('id', mealId)
                .single()
        ]);

        if (!config?.use_custom_menu || !config?.allow_company_menu_editing) {
            return { success: false, error: 'Self-service menu editing is not enabled for your account.' };
        }

        if (!existingMeal || existingMeal.company_id !== companyId) {
            return { success: false, error: 'Unauthorized: You can only delete your own specialty menu items.' };
        }

        const { error } = await supabase
            .from('meals')
            .delete()
            .eq('id', mealId)
            .eq('company_id', companyId);

        if (error) return { success: false, error: error.message };

        await logActivity({
            userRole: 'company',
            action: 'company_specialty_meal_deleted',
            entityType: 'meal',
            entityId: mealId,
            details: { company_id: companyId, name: existingMeal.name },
        });

        revalidatePath('/company/menu');
        revalidatePath('/admin/meals');
        revalidatePath('/', 'layout');

        return { success: true };
    } catch (error: any) {
        console.error('Error deleting company specialty meal:', error);
        return { success: false, error: error.message || 'Failed to delete meal' };
    }
}

