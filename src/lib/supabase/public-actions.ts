'use server';

import { createClient, createAdminClient } from './server';
import { FoodItem, CompanyConfig, TourCompany } from '../types';
import { sendOrderNotificationEmail } from '../brevo';
import { getHoursUntilPickup } from '@/app/company/orders/date-utils';
import { unstable_noStore as noStore } from 'next/cache';

export async function getCompanyBySlug(slug: string) {
    try {
        noStore();
        const supabase = await createClient();
        
        const { data: company, error } = await supabase
            .from('tour_companies')
            .select('*, company_app_config(*)')
            .or(`slug.eq.${slug},default_slug.eq.${slug},generic_slug.eq.${slug}`)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!company) {
            return { success: false, error: 'Company not found' };
        }

        // Fetch global fields and company overrides
        const [globalRes, companyFieldsRes] = await Promise.all([
            supabase.from('form_field_definitions').select('*').eq('is_active', true),
            supabase.from('company_form_fields').select('*').eq('company_id', company.id)
        ]);

        const globalFields = globalRes.data || [];
        const companyOverrides = companyFieldsRes.data || [];

        // Merge: Use override if exists, otherwise default to disabled for custom fields, enabled for core or auto_add
        const formFields = globalFields.map(gf => {
            const override = companyOverrides.find(co => co.field_id === gf.id);
            return {
                ...gf,
                is_enabled: override ? override.is_enabled : (!!gf.is_system_core || !!gf.auto_add),
                sort_order: override ? override.sort_order : 0
            };
        }).sort((a, b) => {
            if (a.location !== b.location) return a.location.localeCompare(b.location);
            return (a.sort_order || 0) - (b.sort_order || 0);
        });
        
        console.log(`[getCompanyBySlug] slug: ${slug}, fields: ${formFields.length}`);
        return { success: true, company, formFields };
    } catch (error: any) {
        if (error?.code === 'PGRST116') {
            return { success: false, error: 'Company not found' };
        }
        console.error(`Error fetching company ${slug}:`, error);
        return { success: false, error: error?.message || 'Unknown error' };
    }
}

export async function getGlobalSettings() {
    try {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('app_settings')
            .select('*')
            .eq('id', '00000000-0000-0000-0000-000000000001')
            .single();

        if (error) throw error;
        return { success: true, settings: data };
    } catch (error: any) {
        console.error('Error fetching global settings:', error);
        return { success: false, error: error.message };
    }
}

export async function getCompanyMeals(companyId: string): Promise<{ success: boolean; meals?: FoodItem[]; error?: string }> {
    try {
        noStore();
        const supabase = await createClient();

        // Check if company uses a custom Specialty Menu
        const { data: config } = await supabase
            .from('company_app_config')
            .select('use_custom_menu')
            .eq('company_id', companyId)
            .maybeSingle();

        if (config?.use_custom_menu) {
            // Return active specialty meals owned by this company, honoring company_menu_selections for hide/sort if present
            const [{ data: specialtyMeals, error: specErr }, { data: selections }] = await Promise.all([
                supabase
                    .from('meals')
                    .select('*')
                    .eq('company_id', companyId)
                    .eq('is_active', true)
                    .eq('approval_status', 'approved')
                    .order('sort_order', { ascending: true }),
                supabase
                    .from('company_menu_selections')
                    .select('meal_id, is_selected, sort_order')
                    .eq('company_id', companyId)
            ]);

            if (specErr) throw specErr;

            const selectionMap = new Map<string, { is_selected: boolean; sort_order: number }>(
                (selections || []).map((s: any) => [s.meal_id, s])
            );

            const meals = (specialtyMeals || [])
                .filter((m: any) => {
                    const sel = selectionMap.get(m.id);
                    return sel ? Boolean(sel.is_selected) : true;
                })
                .map((m: any) => {
                    const sel = selectionMap.get(m.id);
                    return {
                        ...m,
                        sort_order: sel?.sort_order ?? m.sort_order ?? 0
                    };
                })
                .sort((a: any, b: any) => (a.sort_order || 0) - (b.sort_order || 0));

            return { success: true, meals };
        }

        // Standard Master Menu: get this company's selected master meals (company_id IS NULL)
        const { data: results, error: mealsError } = await supabase
            .from('company_menu_selections')
            .select('sort_order, meals(*)')
            .eq('company_id', companyId)
            .eq('is_selected', true)
            .eq('meals.is_active', true)
            .is('meals.company_id', null)
            .order('sort_order', { ascending: true });

        if (mealsError) throw mealsError;

        // Extract and flatten the meals, using the selection's sort_order
        const meals = (results || [])
            .filter(r => r.meals) // Ensure meal exists (not deleted)
            .map(r => ({
                ...(r.meals as any),
                sort_order: r.sort_order // Use the company-specific sort order
            }));

        return { success: true, meals };
    } catch (error: any) {
        console.error('Error fetching company meals:', error);
        return { success: false, error: error.message };
    }
}

export async function submitSupabaseOrder(orderData: any, items: any[]) {
    try {
        // Server-side check: enforce that order date cannot be in the past (Mountain Time - America/Denver)
        if (orderData.tourDate) {
            const options = { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' } as const;
            const formatter = new Intl.DateTimeFormat('en-CA', options); // en-CA format is YYYY-MM-DD
            const mountainTodayStr = formatter.format(new Date());

            if (orderData.tourDate < mountainTodayStr) {
                return { success: false, error: 'Cannot place orders for past dates.' };
            }
        }

        // Check if this is a last-minute order submission (< 14 hours before pickup)
        const hoursUntilPickup = getHoursUntilPickup(orderData.tourDate, orderData.pickUpTime || null);
        const isLastMinute = hoursUntilPickup < 14;

        const supabase = createAdminClient(); // Use admin to bypass RLS for public orders

        // 1. Create the order
        const { data: order, error: orderError } = await supabase
            .from('orders')
            .insert({
                company_id: orderData.companyId,
                customer_name: orderData.fullName,
                guide_name: orderData.guideName || null,
                tour_date: orderData.tourDate,
                pickup_time: orderData.pickUpTime || null,
                notes: orderData.notes || null,
                status: 'pending',
                payment_status: 'unpaid',
                payment_method: orderData.paymentMethod || 'monthly_invoice',
                custom_fields: {
                    ...(orderData.dynamic_fields || {}),
                    is_last_minute: isLastMinute,
                    is_approved: !isLastMinute
                }
            })
            .select()
            .single();

        if (orderError) throw orderError;

        // 2. Create order items
        const orderItems = items.map(item => ({
            order_id: order.id,
            meal_id: item.id,
            meal_name: item.name,
            quantity: item.quantity,
            box_type: (item.selectedOption && (
                ['Box Lunch', 'Junior Box Lunch', 'Bag Lunch', 'Junior Bag Lunch', 'Sandwich only'].includes(item.selectedOption) ||
                item.selectedOption.toLowerCase().startsWith('this is a')
            )) 
                ? item.selectedOption 
                : 'Box Lunch',
            bread_type: item.bread_type || null,
            cookie_choice: item.cookie_choice || null,
            guest_name: item.guest_name || null,
            customizations: item.customizations || null,
            unit_price: item.unitPrice,
            is_comped: item.is_comped || false,
            custom_fields: item.dynamic_fields || {}
        }));

        const { error: itemsError } = await supabase
            .from('order_items')
            .insert(orderItems);

        if (itemsError) throw itemsError;

        // 3. Send notification email to the company (only if NOT using stripe)
        // For Stripe orders, the email will be sent via the webhook upon successful payment
        if (orderData.paymentMethod !== 'stripe') {
            try {
                const { data: company } = await supabase
                    .from('tour_companies')
                    .select('email, name')
                    .eq('id', orderData.companyId)
                    .single();

                if (company?.email) {
                    await sendOrderNotificationEmail(company.email, company.name, orderData, items, isLastMinute);
                }
            } catch (emailError) {
                console.error('Failed to send order notification email:', emailError);
            }
        }

        return { success: true, orderId: order.id, isLastMinute, status: 'pending' };
    } catch (error: any) {
        console.error('Error submitting order to Supabase:', error);
        return { success: false, error: error.message };
    }
}
