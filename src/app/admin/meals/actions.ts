'use server';

import { createAdminClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/supabase/activity-log';
import { sendCompanyMealApprovedEmail, sendCompanyMealDeniedEmail } from '@/lib/brevo';
import { revalidatePath } from 'next/cache';

async function uploadImage(file: File) {
    if (!file || file.size === 0) return null;
    
    const supabase = createAdminClient();
    const fileExt = file.name.split('.').pop();
    const fileName = `${Math.random().toString(36).substring(2)}.${fileExt}`;
    const filePath = `meals/${fileName}`;

    const { data, error } = await supabase.storage
        .from('meal-images')
        .upload(filePath, file);

    if (error) {
        console.error('Storage upload error:', error);
        throw new Error('Failed to upload image');
    }

    const { data: { publicUrl } } = supabase.storage
        .from('meal-images')
        .getPublicUrl(filePath);

    return publicUrl;
}

export async function createMeal(formData: FormData) {
    const supabase = createAdminClient();

    const name = formData.get('name') as string;
    const description = formData.get('description') as string;
    const price = formData.get('price') as string;
    const box_includes = formData.get('box_includes') as string;
    const juniorPrice = formData.get('junior_price') as string;
    const juniorBoxIncludes = formData.get('junior_box_includes') as string;
    
    const meal_type = (formData.get('meal_type') as string) || 'lunch';
    const category = (formData.get('category') as string) || (meal_type !== 'lunch' ? meal_type : 'sandwich');
    const lunch_package = formData.get('lunch_package') as any;
    const allow_split_box = formData.get('allow_split_box') === 'true';
    const is_active = formData.get('is_active') === 'true';
    const rawCompanyId = formData.get('company_id') as string | null;
    const company_id = rawCompanyId && rawCompanyId.trim() !== '' && rawCompanyId !== 'master' ? rawCompanyId.trim() : null;
    const imageFile = formData.get('image_file') as File | null;
    const standardImageFile = formData.get('standard_image_file') as File | null;
    const juniorImageFile = formData.get('junior_image_file') as File | null;

    let image_url = (formData.get('image_url') as string) || '';
    let box_lunch_image_url = (formData.get('standard_image_url') as string) || '';
    let junior_box_lunch_image_url = (formData.get('junior_image_url') as string) || '';
    const sandwichPrice = formData.get('sandwich_price') as string;

    // Debug: log file details received from client
    console.log('[createMeal] Files received:', {
        main: imageFile ? { name: imageFile.name, size: imageFile.size, type: imageFile.type } : 'none',
        standard: standardImageFile ? { name: standardImageFile.name, size: standardImageFile.size, type: standardImageFile.type } : 'none',
        junior: juniorImageFile ? { name: juniorImageFile.name, size: juniorImageFile.size, type: juniorImageFile.type } : 'none',
    });

    if (meal_type === 'lunch' && category === 'sandwich' && (!sandwichPrice || isNaN(parseFloat(sandwichPrice)))) {
        return { success: false, error: 'Sandwich only price is required.' };
    }

    try {
        if (imageFile && imageFile.size > 0) {
            const ext = imageFile.name.split('.').pop() || 'webp';
            const fileName = `main-${crypto.randomUUID()}.${ext}`;
            console.log(`[createMeal] Uploading MAIN: ${fileName} (${imageFile.size} bytes)`);
            const buffer = Buffer.from(await imageFile.arrayBuffer());
            const { data, error: uploadError } = await supabase.storage
                .from('meal-images')
                .upload(fileName, buffer, { contentType: imageFile.type });
            if (uploadError) throw uploadError;
            const { data: { publicUrl } } = supabase.storage.from('meal-images').getPublicUrl(data.path);
            image_url = publicUrl;
        }

        if (standardImageFile && standardImageFile.size > 0) {
            const ext = standardImageFile.name.split('.').pop() || 'webp';
            const fileName = `std-${crypto.randomUUID()}.${ext}`;
            console.log(`[createMeal] Uploading STANDARD: ${fileName} (${standardImageFile.size} bytes)`);
            const buffer = Buffer.from(await standardImageFile.arrayBuffer());
            const { data, error: uploadError } = await supabase.storage
                .from('meal-images')
                .upload(fileName, buffer, { contentType: standardImageFile.type });
            if (uploadError) throw uploadError;
            const { data: { publicUrl } } = supabase.storage.from('meal-images').getPublicUrl(data.path);
            box_lunch_image_url = publicUrl;
        }

        if (juniorImageFile && juniorImageFile.size > 0) {
            const ext = juniorImageFile.name.split('.').pop() || 'webp';
            const fileName = `jr-${crypto.randomUUID()}.${ext}`;
            console.log(`[createMeal] Uploading JUNIOR: ${fileName} (${juniorImageFile.size} bytes)`);
            const buffer = Buffer.from(await juniorImageFile.arrayBuffer());
            const { data, error: uploadError } = await supabase.storage
                .from('meal-images')
                .upload(fileName, buffer, { contentType: juniorImageFile.type });
            if (uploadError) throw uploadError;
            const { data: { publicUrl } } = supabase.storage.from('meal-images').getPublicUrl(data.path);
            junior_box_lunch_image_url = publicUrl;
        }

        // Parse allergens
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

        const insertPayload: any = {
            name,
            description,
            price: parseFloat(price),
            box_includes: meal_type === 'lunch' ? box_includes : null,
            category,
            meal_type,
            lunch_package: meal_type === 'lunch' ? lunch_package : null,
            allow_split_box: meal_type === 'lunch' ? allow_split_box : false,
            allergens,
            is_active,
            image_url,
            box_lunch_image_url: meal_type === 'lunch' ? box_lunch_image_url : null,
            junior_price: (meal_type === 'lunch' && juniorPrice) ? parseFloat(juniorPrice) : null,
            junior_box_includes: meal_type === 'lunch' ? juniorBoxIncludes : null,
            junior_box_lunch_image_url: meal_type === 'lunch' ? junior_box_lunch_image_url : null,
            sandwich_price: (meal_type === 'lunch' && sandwichPrice) ? parseFloat(sandwichPrice) : null,
            sandwich_image_url: null,
            ...(company_id ? { company_id } : {}),
        };

        const { data, error } = await supabase
            .from('meals')
            .insert(insertPayload)
            .select()
            .single();

        if (error) {
            return { success: false, error: error.message };
        }

        if (company_id) {
            await Promise.all([
                supabase.from('company_menu_selections').upsert({
                    company_id,
                    meal_id: data.id,
                    is_selected: true,
                    sort_order: data.sort_order || 0,
                }, { onConflict: 'company_id,meal_id' }),
                supabase.from('company_app_config')
                    .update({ use_custom_menu: true })
                    .eq('company_id', company_id),
            ]);
        }

        await logActivity({
            userRole: 'admin',
            action: 'meal_created',
            entityType: 'meal',
            entityId: data.id,
            details: { name: name, price: price, meal_type: meal_type, company_id },
        });

        revalidatePath('/admin/meals');
        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');

        return { success: true, data };
    } catch (err: any) {
        console.error('[createMeal] Error:', err);
        return { success: false, error: err?.message || 'Failed to create meal' };
    }
}

export async function updateMeal(id: string, formData: FormData) {
    const supabase = createAdminClient();

    const name = formData.get('name') as string;
    const description = formData.get('description') as string;
    const price = formData.get('price') as string;
    const box_includes = formData.get('box_includes') as string;
    const juniorPrice = formData.get('junior_price') as string;
    const juniorBoxIncludes = formData.get('junior_box_includes') as string;
    
    const meal_type = (formData.get('meal_type') as string) || 'lunch';
    const category = (formData.get('category') as string) || (meal_type !== 'lunch' ? meal_type : 'sandwich');
    const lunch_package = formData.get('lunch_package') as any;
    const allow_split_box = formData.get('allow_split_box') === 'true';
    const is_active = formData.get('is_active') === 'true';
    const rawCompanyId = formData.get('company_id') as string | null;
    const company_id = rawCompanyId && rawCompanyId.trim() !== '' && rawCompanyId !== 'master' ? rawCompanyId.trim() : null;
    const imageFile = formData.get('image_file') as File | null;
    const standardImageFile = formData.get('standard_image_file') as File | null;
    const juniorImageFile = formData.get('junior_image_file') as File | null;

    let image_url = (formData.get('image_url') as string) || '';
    let box_lunch_image_url = (formData.get('standard_image_url') as string) || '';
    let junior_box_lunch_image_url = (formData.get('junior_image_url') as string) || '';
    const sandwichPrice = formData.get('sandwich_price') as string;

    // Debug: log file details received from client
    console.log('[updateMeal] Files received:', {
        main: imageFile ? { name: imageFile.name, size: imageFile.size, type: imageFile.type } : 'none',
        standard: standardImageFile ? { name: standardImageFile.name, size: standardImageFile.size, type: standardImageFile.type } : 'none',
        junior: juniorImageFile ? { name: juniorImageFile.name, size: juniorImageFile.size, type: juniorImageFile.type } : 'none',
    });
    console.log('[updateMeal] Existing URLs:', { image_url, box_lunch_image_url, junior_box_lunch_image_url });

    if (meal_type === 'lunch' && category === 'sandwich' && (!sandwichPrice || isNaN(parseFloat(sandwichPrice)))) {
        return { success: false, error: 'Sandwich only price is required.' };
    }

    try {
        // Upload each image with a completely unique UUID-based filename
        if (imageFile && imageFile.size > 0) {
            const ext = imageFile.name.split('.').pop() || 'webp';
            const fileName = `main-${crypto.randomUUID()}.${ext}`;
            console.log(`[updateMeal] Uploading MAIN image: ${fileName} (${imageFile.size} bytes)`);
            const buffer = Buffer.from(await imageFile.arrayBuffer());
            const { data, error: uploadError } = await supabase.storage
                .from('meal-images')
                .upload(fileName, buffer, { contentType: imageFile.type });
            if (uploadError) throw uploadError;
            const { data: { publicUrl } } = supabase.storage.from('meal-images').getPublicUrl(data.path);
            image_url = publicUrl;
        }

        if (standardImageFile && standardImageFile.size > 0) {
            const ext = standardImageFile.name.split('.').pop() || 'webp';
            const fileName = `std-${crypto.randomUUID()}.${ext}`;
            console.log(`[updateMeal] Uploading STANDARD image: ${fileName} (${standardImageFile.size} bytes)`);
            const buffer = Buffer.from(await standardImageFile.arrayBuffer());
            const { data, error: uploadError } = await supabase.storage
                .from('meal-images')
                .upload(fileName, buffer, { contentType: standardImageFile.type });
            if (uploadError) throw uploadError;
            const { data: { publicUrl } } = supabase.storage.from('meal-images').getPublicUrl(data.path);
            box_lunch_image_url = publicUrl;
        }

        if (juniorImageFile && juniorImageFile.size > 0) {
            const ext = juniorImageFile.name.split('.').pop() || 'webp';
            const fileName = `jr-${crypto.randomUUID()}.${ext}`;
            console.log(`[updateMeal] Uploading JUNIOR image: ${fileName} (${juniorImageFile.size} bytes)`);
            const buffer = Buffer.from(await juniorImageFile.arrayBuffer());
            const { data, error: uploadError } = await supabase.storage
                .from('meal-images')
                .upload(fileName, buffer, { contentType: juniorImageFile.type });
            if (uploadError) throw uploadError;
            const { data: { publicUrl } } = supabase.storage.from('meal-images').getPublicUrl(data.path);
            junior_box_lunch_image_url = publicUrl;
        }

        // Sandwich uses main image_url directly

        console.log('[updateMeal] Final URLs being saved:', { image_url, box_lunch_image_url, junior_box_lunch_image_url });

        // Parse allergens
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

        const updates: any = {
            name,
            description,
            price: parseFloat(price),
            box_includes: meal_type === 'lunch' ? box_includes : null,
            category,
            meal_type,
            lunch_package: meal_type === 'lunch' ? lunch_package : null,
            allow_split_box: meal_type === 'lunch' ? allow_split_box : false,
            allergens,
            is_active,
            image_url,
            box_lunch_image_url: meal_type === 'lunch' ? box_lunch_image_url : null,
            junior_price: (meal_type === 'lunch' && juniorPrice) ? parseFloat(juniorPrice) : null,
            junior_box_includes: meal_type === 'lunch' ? juniorBoxIncludes : null,
            junior_box_lunch_image_url: meal_type === 'lunch' ? junior_box_lunch_image_url : null,
            sandwich_price: (meal_type === 'lunch' && sandwichPrice) ? parseFloat(sandwichPrice) : null,
            sandwich_image_url: null
        };

        const { data, error } = await supabase
            .from('meals')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error) {
            return { success: false, error: error.message };
        }

        await logActivity({
            userRole: 'admin',
            action: 'meal_updated',
            entityType: 'meal',
            entityId: id,
            details: { name: updates.name, changes: updates },
        });

        return { success: true, data };
    } catch (err: any) {
        console.error('[updateMeal] Error:', err);
        return { success: false, error: err?.message || 'Failed to update meal' };
    }
}

export async function deleteMeal(id: string) {
    const supabase = createAdminClient();

    // Get meal name before deleting for the log
    const { data: meal } = await supabase
        .from('meals')
        .select('name')
        .eq('id', id)
        .single();

    const { error } = await supabase
        .from('meals')
        .delete()
        .eq('id', id);

    if (error) {
        return { success: false, error: error.message };
    }

    await logActivity({
        userRole: 'admin',
        action: 'meal_deleted',
        entityType: 'meal',
        entityId: id,
        details: { name: meal?.name },
    });

    return { success: true };
}

export async function toggleMealActive(id: string, isActive: boolean) {
    const supabase = createAdminClient();

    const { error } = await supabase
        .from('meals')
        .update({ is_active: isActive })
        .eq('id', id);

    if (error) {
        return { success: false, error: error.message };
    }

    await logActivity({
        userRole: 'admin',
        action: isActive ? 'meal_activated' : 'meal_deactivated',
        entityType: 'meal',
        entityId: id,
    });

    return { success: true };
}

export async function updateMealSortOrder(id: string, newOrder: number) {
    const supabase = createAdminClient();

    const { error } = await supabase
        .from('meals')
        .update({ sort_order: newOrder })
        .eq('id', id);

    if (error) {
        return { success: false, error: error.message };
    }

    revalidatePath('/admin/meals');
    revalidatePath('/company/menu');
    revalidatePath('/', 'layout');
    return { success: true };
}

export async function cloneMealsToMenu(mealIds: string[], targetCompanyId: string | null) {
    const supabase = createAdminClient();
    const cleanTargetCompanyId = targetCompanyId && targetCompanyId !== 'master' ? targetCompanyId : null;

    if (!mealIds || mealIds.length === 0) {
        return { success: false, error: 'No meals selected to copy.' };
    }

    try {
        const { data: sourceMeals, error: fetchError } = await supabase
            .from('meals')
            .select('*')
            .in('id', mealIds)
            .order('sort_order', { ascending: true });

        if (fetchError || !sourceMeals || sourceMeals.length === 0) {
            return { success: false, error: fetchError?.message || 'Source meals not found.' };
        }

        const { data: existingTargetMeals } = cleanTargetCompanyId
            ? await supabase.from('meals').select('sort_order').eq('company_id', cleanTargetCompanyId)
            : await supabase.from('meals').select('sort_order').is('company_id', null);

        let nextSortOrder = (existingTargetMeals || []).reduce(
            (max: number, m: any) => Math.max(max, m.sort_order || 0),
            0
        );

        const payloads = sourceMeals.map((src: any) => {
            nextSortOrder += 1;
            const isSameMenu = (src.company_id || null) === cleanTargetCompanyId;
            return {
                name: isSameMenu ? `${src.name} (Copy)` : src.name,
                name_es: src.name_es || null,
                description: src.description,
                image_url: src.image_url,
                box_lunch_image_url: src.box_lunch_image_url,
                junior_box_lunch_image_url: src.junior_box_lunch_image_url,
                sandwich_image_url: src.sandwich_image_url,
                price: src.price,
                junior_price: src.junior_price,
                sandwich_price: src.sandwich_price,
                box_includes: src.box_includes,
                junior_box_includes: src.junior_box_includes,
                category: src.category,
                meal_type: src.meal_type || 'lunch',
                lunch_package: src.lunch_package,
                allow_split_box: src.allow_split_box,
                allergens: src.allergens || [],
                is_active: src.is_active,
                sort_order: nextSortOrder,
                company_id: cleanTargetCompanyId,
                source_meal_id: src.id,
            };
        });

        const { data: insertedMeals, error: insertError } = await supabase
            .from('meals')
            .insert(payloads)
            .select();

        if (insertError) {
            return { success: false, error: insertError.message };
        }

        if (cleanTargetCompanyId && insertedMeals && insertedMeals.length > 0) {
            const selectionRows = insertedMeals.map((m: any) => ({
                company_id: cleanTargetCompanyId,
                meal_id: m.id,
                is_selected: true,
                sort_order: m.sort_order || 0,
            }));

            await Promise.all([
                supabase.from('company_menu_selections').upsert(selectionRows, { onConflict: 'company_id,meal_id' }),
                supabase.from('company_app_config')
                    .update({ use_custom_menu: true })
                    .eq('company_id', cleanTargetCompanyId),
            ]);
        }

        await logActivity({
            userRole: 'admin',
            action: 'meals_cloned_to_menu',
            entityType: 'meal',
            entityId: cleanTargetCompanyId || undefined,
            details: {
                target_company_id: cleanTargetCompanyId,
                count: insertedMeals?.length || 0,
                source_meal_ids: mealIds,
            },
        });

        revalidatePath('/admin/meals');
        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');

        return { success: true, data: insertedMeals || [] };
    } catch (err: any) {
        console.error('[cloneMealsToMenu] Error:', err);
        return { success: false, error: err?.message || 'Failed to clone meals.' };
    }
}

export async function bulkUpdateBoxIncludes(
    companyId: string,
    findText: string,
    replaceText: string,
    caseSensitive: boolean = false
) {
    const supabase = createAdminClient();
    if (!companyId || !findText) {
        return { success: false, error: 'Company and search text are required.' };
    }

    try {
        const { data: meals, error } = await supabase
            .from('meals')
            .select('id, box_includes, junior_box_includes')
            .eq('company_id', companyId);

        if (error) return { success: false, error: error.message };
        if (!meals || meals.length === 0) {
            return { success: false, error: 'No specialty meals found for this company.' };
        }

        const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');

        let updatedCount = 0;
        const updatedRows: { id: string; box_includes: string | null; junior_box_includes: string | null }[] = [];

        for (const meal of meals) {
            const origBox = meal.box_includes || '';
            const origJr = meal.junior_box_includes || '';
            const nextBox = origBox ? origBox.replace(regex, replaceText).replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ',').trim() : meal.box_includes;
            const nextJr = origJr ? origJr.replace(regex, replaceText).replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ',').trim() : meal.junior_box_includes;

            if (nextBox !== meal.box_includes || nextJr !== meal.junior_box_includes) {
                const { error: updErr } = await supabase
                    .from('meals')
                    .update({ box_includes: nextBox, junior_box_includes: nextJr })
                    .eq('id', meal.id);

                if (!updErr) {
                    updatedCount++;
                    updatedRows.push({ id: meal.id, box_includes: nextBox, junior_box_includes: nextJr });
                }
            }
        }

        await logActivity({
            userRole: 'admin',
            action: 'specialty_menu_bulk_box_includes_updated',
            entityType: 'company',
            entityId: companyId,
            details: { findText, replaceText, updatedCount },
        });

        revalidatePath('/admin/meals');
        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');

        return { success: true, updatedCount, updatedRows };
    } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to update box includes.' };
    }
}

export async function toggleCompanyCustomMenu(companyId: string, useCustomMenu: boolean) {
    const supabase = createAdminClient();
    const { error } = await supabase
        .from('company_app_config')
        .update({ use_custom_menu: useCustomMenu })
        .eq('company_id', companyId);

    if (error) {
        return { success: false, error: error.message };
    }

    await logActivity({
        userRole: 'admin',
        action: useCustomMenu ? 'company_custom_menu_enabled' : 'company_custom_menu_disabled',
        entityType: 'company',
        entityId: companyId,
    });

    revalidatePath('/admin/meals');
    revalidatePath('/admin/companies');
    revalidatePath('/company/menu');
    revalidatePath('/', 'layout');
    return { success: true };
}

export async function toggleCompanyMenuEditing(companyId: string, allowEditing: boolean) {
    const supabase = createAdminClient();
    const { error } = await supabase
        .from('company_app_config')
        .update({ allow_company_menu_editing: allowEditing })
        .eq('company_id', companyId);

    if (error) {
        return { success: false, error: error.message };
    }

    await logActivity({
        userRole: 'admin',
        action: allowEditing ? 'company_menu_self_editing_enabled' : 'company_menu_self_editing_disabled',
        entityType: 'company',
        entityId: companyId,
    });

    revalidatePath('/admin/meals');
    revalidatePath('/admin/companies');
    revalidatePath('/company/menu');
    return { success: true };
}

export async function approveCompanyMealRequest(mealId: string) {
    const supabase = createAdminClient();
    try {
        const { data: meal, error: fetchErr } = await supabase
            .from('meals')
            .select('*, tour_companies(id, name, email)')
            .eq('id', mealId)
            .single();

        if (fetchErr || !meal) {
            return { success: false, error: fetchErr?.message || 'Meal request not found.' };
        }

        const { data: updatedMeal, error: updateErr } = await supabase
            .from('meals')
            .update({
                approval_status: 'approved',
                is_active: true,
                rejection_reason: null,
            })
            .eq('id', mealId)
            .select()
            .single();

        if (updateErr) {
            return { success: false, error: updateErr.message };
        }

        if (meal.company_id) {
            await supabase.from('company_menu_selections').upsert({
                company_id: meal.company_id,
                meal_id: mealId,
                is_selected: true,
                sort_order: meal.sort_order || 0,
            }, { onConflict: 'company_id,meal_id' });
        }

        const company = Array.isArray(meal.tour_companies) ? meal.tour_companies[0] : meal.tour_companies;
        if (company?.email) {
            try {
                await sendCompanyMealApprovedEmail(company.email, company.name || 'Tour Company', meal.name);
            } catch (emailErr) {
                console.error('Failed to send approval email:', emailErr);
            }
        }

        await logActivity({
            userRole: 'admin',
            action: 'meal_request_approved',
            entityType: 'meal',
            entityId: mealId,
            details: { company_id: meal.company_id, name: meal.name },
        });

        revalidatePath('/admin');
        revalidatePath('/admin/meals');
        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');

        return { success: true, data: updatedMeal };
    } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to approve meal request.' };
    }
}

export async function denyCompanyMealRequest(mealId: string, customMessage: string) {
    const supabase = createAdminClient();
    const message = (customMessage || '').trim();
    if (!message) {
        return { success: false, error: 'Please write an email message explaining why the request was denied.' };
    }

    try {
        const { data: meal, error: fetchErr } = await supabase
            .from('meals')
            .select('*, tour_companies(id, name, email)')
            .eq('id', mealId)
            .single();

        if (fetchErr || !meal) {
            return { success: false, error: fetchErr?.message || 'Meal request not found.' };
        }

        const { data: updatedMeal, error: updateErr } = await supabase
            .from('meals')
            .update({
                approval_status: 'rejected',
                is_active: false,
                rejection_reason: message,
            })
            .eq('id', mealId)
            .select()
            .single();

        if (updateErr) {
            return { success: false, error: updateErr.message };
        }

        if (meal.company_id) {
            await supabase
                .from('company_menu_selections')
                .update({ is_selected: false })
                .eq('company_id', meal.company_id)
                .eq('meal_id', mealId);
        }

        const company = Array.isArray(meal.tour_companies) ? meal.tour_companies[0] : meal.tour_companies;
        if (company?.email) {
            try {
                await sendCompanyMealDeniedEmail(company.email, company.name || 'Tour Company', meal.name, message);
            } catch (emailErr) {
                console.error('Failed to send denial email:', emailErr);
            }
        }

        await logActivity({
            userRole: 'admin',
            action: 'meal_request_denied',
            entityType: 'meal',
            entityId: mealId,
            details: { company_id: meal.company_id, name: meal.name, message },
        });

        revalidatePath('/admin');
        revalidatePath('/admin/meals');
        revalidatePath('/company/menu');
        revalidatePath('/', 'layout');

        return { success: true, data: updatedMeal };
    } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to deny meal request.' };
    }
}
