'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
    DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { CheckCircle2, XCircle, UtensilsCrossed, Loader2, Building2, ExternalLink, Clock } from 'lucide-react';
import { approveCompanyMealRequest, denyCompanyMealRequest } from './meals/actions';
import { toast } from 'sonner';
import FormattedText from '@/components/ui/FormattedText';

interface PendingMealRequest {
    id: string;
    name: string;
    description?: string | null;
    box_includes?: string | null;
    image_url?: string | null;
    meal_type?: string | null;
    category?: string | null;
    company_id?: string | null;
    created_at: string;
    tour_companies?: {
        id: string;
        name: string;
        email?: string | null;
    } | {
        id: string;
        name: string;
        email?: string | null;
    }[] | null;
}

interface PendingMealRequestsCardProps {
    initialRequests: PendingMealRequest[];
    onResolved?: (mealId: string, newStatus: 'approved' | 'rejected') => void;
}

export default function PendingMealRequestsCard({ initialRequests, onResolved }: PendingMealRequestsCardProps) {
    const [requests, setRequests] = useState<PendingMealRequest[]>(initialRequests);
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [denyingMeal, setDenyingMeal] = useState<PendingMealRequest | null>(null);
    const [denialMessage, setDenialMessage] = useState('');
    const [sendingDenial, setSendingDenial] = useState(false);

    if (requests.length === 0) return null;

    const getCompany = (req: PendingMealRequest) =>
        Array.isArray(req.tour_companies) ? req.tour_companies[0] : req.tour_companies;

    async function handleApprove(req: PendingMealRequest) {
        setProcessingId(req.id);
        try {
            const res = await approveCompanyMealRequest(req.id);
            if (res.success) {
                setRequests(prev => prev.filter(r => r.id !== req.id));
                onResolved?.(req.id, 'approved');
                toast.success(`Approved "${req.name}" and emailed ${getCompany(req)?.name || 'the company'}.`);
            } else {
                toast.error(res.error || 'Failed to approve meal request');
            }
        } finally {
            setProcessingId(null);
        }
    }

    function openDenyDialog(req: PendingMealRequest) {
        setDenyingMeal(req);
        setDenialMessage(
            `Unfortunately, we are unable to approve "${req.name}" for your specialty menu at this time. Please let us know if you would like to adjust the ingredients or discuss another option.`
        );
    }

    async function handleConfirmDeny(e: React.FormEvent) {
        e.preventDefault();
        if (!denyingMeal || !denialMessage.trim()) return;
        setSendingDenial(true);
        try {
            const res = await denyCompanyMealRequest(denyingMeal.id, denialMessage.trim());
            if (res.success) {
                setRequests(prev => prev.filter(r => r.id !== denyingMeal.id));
                onResolved?.(denyingMeal.id, 'rejected');
                toast.success(`Denied "${denyingMeal.name}" and emailed ${getCompany(denyingMeal)?.name || 'the company'}.`);
                setDenyingMeal(null);
                setDenialMessage('');
            } else {
                toast.error(res.error || 'Failed to deny meal request');
            }
        } finally {
            setSendingDenial(false);
        }
    }

    return (
        <>
            <Card className="border-amber-200/80 shadow-sm bg-gradient-to-br from-amber-50/40 via-white to-white">
                <CardHeader className="pb-3 flex flex-row items-center justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-3">
                        <div className="size-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                            <Clock className="size-5" />
                        </div>
                        <div>
                            <CardTitle className="text-base font-bold text-gray-900 flex items-center gap-2">
                                Pending Custom Meal Requests
                                <Badge className="bg-amber-500 text-white border-none text-[10px] font-bold">
                                    {requests.length}
                                </Badge>
                            </CardTitle>
                            <CardDescription className="text-xs">
                                Tour companies have submitted these custom meals for your approval before they appear on their Specialty Menu.
                            </CardDescription>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-3">
                    {requests.map((req) => {
                        const company = getCompany(req);
                        const isBusy = processingId === req.id;
                        return (
                            <div
                                key={req.id}
                                className="p-4 rounded-2xl border border-gray-100 bg-white shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4"
                            >
                                <div className="flex items-start gap-4 min-w-0 flex-1">
                                    <div className="w-24 h-16 rounded-xl bg-gray-100 border border-gray-100 overflow-hidden shrink-0 flex items-center justify-center">
                                        {req.image_url ? (
                                            <img src={req.image_url} alt={req.name} className="size-full object-cover" />
                                        ) : (
                                            <UtensilsCrossed className="size-6 text-gray-300" />
                                        )}
                                    </div>
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h4 className="font-bold text-sm text-gray-900">{req.name}</h4>
                                            <Badge variant="outline" className="text-[10px] font-bold capitalize border-violet-200 bg-violet-50 text-violet-700">
                                                {req.meal_type || 'lunch'} · {req.category || 'sandwich'}
                                            </Badge>
                                        </div>
                                        <p className="text-xs font-semibold text-gray-600 flex items-center gap-1.5">
                                            <Building2 className="size-3.5 text-gray-400" />
                                            <span>{company?.name || 'Tour Company'}</span>
                                            {req.company_id && (
                                                <Link
                                                    href={`/admin/meals?company=${req.company_id}`}
                                                    className="inline-flex items-center gap-1 text-violet-600 hover:underline ml-1"
                                                >
                                                    View Menu <ExternalLink className="size-3" />
                                                </Link>
                                            )}
                                        </p>
                                        {req.description && (
                                            <div className="text-xs text-gray-500 line-clamp-2">
                                                <FormattedText text={req.description} />
                                            </div>
                                        )}
                                        {req.box_includes && (
                                            <p className="text-[11px] text-gray-500">
                                                <strong>Includes:</strong> {req.box_includes}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        disabled={isBusy}
                                        onClick={() => openDenyDialog(req)}
                                        className="h-9 rounded-xl border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 font-bold text-xs gap-1.5"
                                    >
                                        <XCircle className="size-3.5" />
                                        Deny
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={isBusy}
                                        onClick={() => handleApprove(req)}
                                        className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5"
                                    >
                                        {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                                        Approve
                                    </Button>
                                </div>
                            </div>
                        );
                    })}
                </CardContent>
            </Card>

            {/* Denial Email Content Dialog */}
            <Dialog open={!!denyingMeal} onOpenChange={(open) => !open && setDenyingMeal(null)}>
                <DialogContent className="sm:max-w-[520px]">
                    <DialogHeader>
                        <DialogTitle>Deny Custom Meal Request</DialogTitle>
                        <DialogDescription>
                            Write the email message that will be sent to{' '}
                            <strong>{denyingMeal ? getCompany(denyingMeal)?.name : 'the company'}</strong>{' '}
                            regarding &ldquo;{denyingMeal?.name}&rdquo;.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleConfirmDeny} className="space-y-4 mt-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="denial_email_body" className="text-xs font-bold">Email Message *</Label>
                            <Textarea
                                id="denial_email_body"
                                required
                                rows={5}
                                value={denialMessage}
                                onChange={(e) => setDenialMessage(e.target.value)}
                                placeholder="Explain why this custom meal request was denied..."
                            />
                        </div>
                        <DialogFooter className="pt-2 border-t border-gray-100">
                            <Button type="button" variant="outline" onClick={() => setDenyingMeal(null)}>
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={sendingDenial || !denialMessage.trim()}
                                className="bg-rose-600 hover:bg-rose-700 text-white font-bold gap-1.5"
                            >
                                {sendingDenial && <Loader2 className="size-3.5 animate-spin" />}
                                Send Denial Email
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}
