import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowRight, Check, Leaf, ShoppingBag, Star, UtensilsCrossed, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { apiError } from '../../components/SocketBridge';
import { EmptyState, ErrorBanner, LoadingState } from '../../components/PagePrimitives';
import { LanguageSelector } from '../../components/LanguageSelector';
import { useLocalization } from '../../localization/LocalizationContext';
import { formatCurrency } from '../../utils/format';
import type { MenuItem } from '../../types';
import { translateStatic } from '../../localization/translator';

interface ThemeCssProperties extends CSSProperties {
  '--forest'?: string;
  '--forest-deep'?: string;
  '--theme-accent'?: string;
  '--theme-canvas'?: string;
}

interface TrackedOrder {
  id: string;
  orderNumber: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

interface OrderFeedback {
  rating: number;
  comment: string | null;
  createdAt: string;
}

interface CustomerOrderDetails extends TrackedOrder {
  orderType: string;
  tableNumber?: string;
  notes?: string;
  total: number;
  items: { itemName: string; quantity: number; unitPrice: number; itemNotes?: string }[];
  feedback: OrderFeedback | null;
}

export function CustomerOrderPage() {
  const { translate } = useLocalization();
  const [params] = useSearchParams();
  const branchId = params.get('branch') ?? '';
  const tableId = params.get('table') ?? undefined;
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [themeName, setThemeName] = useState('Thyme');
  const [themeColors, setThemeColors] = useState({ primary: '#244B3A', accent: '#C99A63', background: '#FAFBF8' });
  const [loading, setLoading] = useState(true);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [orderType, setOrderType] = useState<'DineIn' | 'Takeaway'>(tableId ? 'DineIn' : 'Takeaway');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<TrackedOrder>();
  const [trackingError, setTrackingError] = useState('');
  const [orderDetails, setOrderDetails] = useState<CustomerOrderDetails>();
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [clockNow, setClockNow] = useState(Date.now());

  useEffect(() => {
    if (!success || ['Completed', 'Cancelled'].includes(success.status)) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [success?.id, success?.status]);

  useEffect(() => {
    if (!branchId) { setError(translate('This menu link is missing its restaurant location. Please scan the QR code again.')); setLoading(false); return; }
    setLoading(true);
    setMenu([]);
    setThemeName('Thyme');
    setThemeColors({ primary: '#244B3A', accent: '#C99A63', background: '#FAFBF8' });
    setError('');
    Promise.all([
      api.get(`/customer/public/${branchId}/menu`)
        .then(({ data }) => setMenu(data))
        .catch((err) => setError(apiError(err))),
      api.get(`/customer/public/${branchId}/theme`)
        .then(({ data }) => {
          setThemeName(data.themeName);
          setThemeColors({ primary: data.themePrimary, accent: data.themeAccent, background: data.themeBackground });
        })
        .catch((err) => setError(apiError(err))),
    ])
      .finally(() => setLoading(false));
  }, [branchId, translate]);

  useEffect(() => {
    setSuccess(undefined);
    setTrackingError('');
    setOrderDetails(undefined);
    setDetailsError('');
  }, [branchId]);

  useEffect(() => {
    if (!success || !branchId || ['Completed', 'Cancelled'].includes(success.status)) return;
    let active = true;
    const refreshStatus = () => {
      api.get(`/customer/public/${branchId}/orders/${success.id}/status`)
        .then(({ data }) => {
          if (!active) return;
          setSuccess((current) => current?.id === data.id
            ? {
                id: data.id, orderNumber: data.orderNumber, status: data.status,
                createdAt: data.createdAt, updatedAt: data.updatedAt,
              }
            : current);
          setOrderDetails((current) => {
            if (!current || current.id !== data.id) return current;
            return { ...current, status: data.status, updatedAt: data.updatedAt };
          });
          setTrackingError('');
        })
        .catch((err) => {
          if (active) setTrackingError(apiError(err));
        });
    };
    refreshStatus();
    const interval = window.setInterval(refreshStatus, 5000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [branchId, success?.id, success?.status]);

  const groupedMenu = useMemo(() => {
    const groups = new Map<string, MenuItem[]>();
    for (const item of menu) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
    return [...groups.entries()];
  }, [menu]);
  const cartTotal = menu.reduce((sum, item) => sum + (quantities[item.id] ?? 0) * Number(item.price), 0);
  const cartCount = Object.values(quantities).reduce((sum, quantity) => sum + quantity, 0);
  const themeStyle: ThemeCssProperties | undefined = themeName === 'Custom' ? {
    '--forest': themeColors.primary,
    '--forest-deep': themeColors.primary,
    '--theme-accent': themeColors.accent,
    '--theme-canvas': themeColors.background,
  } : undefined;
  const openOrderDetails = async () => {
    if (!success) return;
    setDetailsLoading(true);
    setDetailsError('');
    try {
      const { data } = await api.get(`/customer/public/${branchId}/orders/${success.id}`);
      setOrderDetails(data);
    } catch (err) {
      setDetailsError(apiError(err));
    } finally {
      setDetailsLoading(false);
    }
  };
  const submitOrder = async () => {
    const items = Object.entries(quantities).filter(([, quantity]) => quantity > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (!items.length) { setError(translate('Add something delicious to your order first.')); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/customer/public/${branchId}/orders`, { items, tableId: orderType === 'DineIn' ? tableId : null, orderType });
      setClockNow(Date.now());
      setSuccess({
        id: data.id, orderNumber: data.orderNumber, status: data.status,
        createdAt: data.createdAt, updatedAt: data.updatedAt,
      });
      setTrackingError('');
      setQuantities({});
    } catch (err) { setError(apiError(err)); }
    finally { setBusy(false); }
  };

  return <main className={`customer-page theme-${themeName.toLowerCase()}`} style={themeStyle}>
    <header className="customer-header"><Link to="/order" className="brand"><span className="brand-mark"><Leaf size={18} /></span> {translate('thyme')}<span className="brand-dot">{translateStatic(".")}</span></Link>
      <div className="customer-account"><LanguageSelector /><span>{translate('Guest ordering')}</span></div>
    </header>
    <div className="customer-content">
      <section className="customer-hero"><span className="eyebrow">{translate('A LITTLE SOMETHING GOOD')}</span><h1>{translate('Made with care.')}<br /><em>{translate('Just for you.')}</em></h1><p>{translate('Take a look around the menu and choose what sounds lovely.')}</p><span className="customer-hero-leaf"><Leaf size={76} /></span></section>
      {error && <ErrorBanner message={error} />}
      {success && <div className="customer-success"><span><Check size={18} /></span><div><strong>{translate('Order #')}{success.orderNumber} {translate('is with the kitchen.')}</strong><div className="customer-order-status"><span className={`status-pill status-${success.status.toLowerCase()}`}>{translate(success.status)}</span><small>{translate('Order status')}</small></div><small>{translate('Elapsed time')}: {formatElapsedTime(success.createdAt, success.updatedAt, success.status, clockNow)}</small><small>{translate('We’ll get started on it right away.')}</small>{trackingError && <small className="order-tracking-error">{translate('Live status is temporarily unavailable.')}</small>}<button className="customer-order-details-link" onClick={() => void openOrderDetails()} disabled={detailsLoading}>{detailsLoading ? translate('Loading order details…') : translate('View full order details')}<ArrowRight size={14} /></button>{detailsError && <small className="order-tracking-error">{detailsError}</small>}</div><button onClick={() => setSuccess(undefined)} aria-label={translate('Dismiss')}><X size={15} /></button></div>}
      {loading ? <LoadingState label={translate('Loading menu…')} /> : !menu.length ? error ? null : <EmptyState title={translate('A fresh menu is on its way.')} text={translate('This restaurant hasn’t added any dishes yet.')} icon={<UtensilsCrossed />} /> :
        <div className="customer-layout"><div className="customer-menu">
          {groupedMenu.map(([category, items]) => <section className="customer-category" key={category}><div className="customer-category-head"><span className="eyebrow">{translate('SOMETHING FROM THE KITCHEN')}</span><h2>{category}</h2></div><div className="customer-dishes">{items.map((item) => <article className="customer-dish" key={item.id}>
            <div className="customer-dish-copy"><h3>{item.name}</h3><p>{item.description || translate('Made fresh with care.')}</p><strong>{Number(item.originalPrice) > Number(item.price) && <del>{formatCurrency(Number(item.originalPrice))}</del>}{formatCurrency(Number(item.price))}</strong></div>
            <div className="customer-dish-art">{item.imageUrl ? <img src={item.imageUrl} alt={translateStatic("")} /> : <UtensilsCrossed size={21} />}</div>
            <div className="quantity-stepper customer-stepper"><button aria-label={`${translate('Remove one')} ${item.name}`} onClick={() => setQuantities((current) => ({ ...current, [item.id]: Math.max(0, (current[item.id] ?? 0) - 1) }))}>{translateStatic("−")}</button><span>{quantities[item.id] ?? 0}</span><button aria-label={`${translate('Add one')} ${item.name}`} onClick={() => setQuantities((current) => ({ ...current, [item.id]: (current[item.id] ?? 0) + 1 }))}>{translateStatic("+")}</button></div>
          </article>)}</div></section>)}
        </div>
        <aside className="customer-cart"><span className="eyebrow">{translate('A LITTLE SOMETHING FOR YOU')}</span><h2>{translate('Your order')}</h2>
          <label className="customer-type">{translate('Enjoying it here or taking it along?')}<select className="form-select" value={orderType} onChange={(event) => setOrderType(event.target.value as 'DineIn' | 'Takeaway')}><option value="DineIn">{translate('Dine in')}</option><option value="Takeaway">{translate('Takeaway')}</option></select></label>
          {!cartCount ? <div className="cart-empty"><ShoppingBag size={21} /><span>{translate('Your order is waiting')}<br />{translate('for its first lovely thing.')}</span></div> : <div className="cart-lines">{menu.filter((item) => quantities[item.id]).map((item) => <div className="cart-line" key={item.id}><span>{quantities[item.id]}{translateStatic("× ")}{item.name}</span><strong>{formatCurrency(Number(item.price) * quantities[item.id])}</strong></div>)}</div>}
          <div className="cart-total"><span>{translate('Subtotal')}</span><strong>{formatCurrency(cartTotal)}</strong></div>
          <button className="btn btn-forest w-100 customer-place" disabled={busy || cartCount === 0} onClick={submitOrder}>{busy ? translate('Sending to the kitchen…') : <>{translate('Place your order')} <ArrowRight size={15} /></>}</button>
        </aside></div>}
    </div>
    <footer className="customer-footer">{translate('A little thyme goes a long way.')} <span>{translate('POWERED BY THYME.')}</span></footer>
    {orderDetails && <CustomerOrderDetailsModal
      order={orderDetails}
      branchId={branchId}
      clockNow={clockNow}
      onClose={() => setOrderDetails(undefined)}
      onFeedbackSubmitted={(feedback) => setOrderDetails((current) => current?.id === orderDetails.id ? { ...current, feedback } : current)}
    />}
  </main>;
}

function CustomerOrderDetailsModal({
  order,
  branchId,
  clockNow,
  onClose,
  onFeedbackSubmitted,
}: {
  order: CustomerOrderDetails;
  branchId: string;
  clockNow: number;
  onClose: () => void;
  onFeedbackSubmitted: (feedback: OrderFeedback) => void;
}) {
  const { translate } = useLocalization();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canReview = ['Served', 'Completed'].includes(order.status);
  const submitFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/customer/public/${branchId}/orders/${order.id}/feedback`, { rating, comment });
      onFeedbackSubmitted(data);
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="order-modal customer-order-modal" role="dialog" aria-modal="true" aria-labelledby="customer-order-title">
      <div className="modal-header"><div><span className="eyebrow">{translate(order.tableNumber ? `TABLE ${order.tableNumber}` : order.orderType.toUpperCase())}</span><h2 id="customer-order-title">{translate('Order #')}{order.orderNumber}</h2></div><button className="icon-button" onClick={onClose} aria-label={translate('Close order details')}><X /></button></div>
      <div className="order-details-meta"><span className={`status-pill status-${order.status.toLowerCase()}`}>{translate(order.status)}</span><span>{new Date(order.createdAt).toLocaleString()}</span></div>
      <div className="customer-order-facts"><span>{translate('Order type')}: {translate(order.orderType)}</span>{order.tableNumber && <span>{translate('Table')} {order.tableNumber}</span>}<span>{translate('Elapsed time')}: {formatElapsedTime(order.createdAt, order.updatedAt, order.status, clockNow)}</span></div>
      {order.notes && <p className="order-details-notes">{order.notes}</p>}
      <div className="order-details-items">{order.items.map((item, index) => <div className="ticket-item" key={`${item.itemName}-${index}`}><span><b>{item.quantity}{translate('×')}</b> {item.itemName}{item.itemNotes && <small className="order-item-notes">{item.itemNotes}</small>}</span><span>{formatCurrency(Number(item.quantity) * Number(item.unitPrice))}</span></div>)}</div>
      <div className="ticket-total"><span>{translate('Total')}</span><strong>{formatCurrency(Number(order.total))}</strong></div>
      <section className="customer-feedback-section">
        <span className="eyebrow">{translate('YOUR FEEDBACK')}</span>
        <h3>{translate('How was your order?')}</h3>
        {order.feedback ? <div className="submitted-feedback"><div className="feedback-stars" aria-label={`${order.feedback.rating} ${translate('out of 5 stars')}`}>{[1, 2, 3, 4, 5].map((star) => <Star key={star} size={17} fill={star <= (order.feedback?.rating ?? 0) ? 'currentColor' : 'none'} />)}</div>{order.feedback.comment && <p>{order.feedback.comment}</p>}<small>{translate('Thank you for sharing your feedback.')}</small></div> :
          canReview ? <form onSubmit={(event) => void submitFeedback(event)}>
            <div className="feedback-stars" role="group" aria-label={translate('Rate your order')}>
              {[1, 2, 3, 4, 5].map((value) => <button type="button" key={value} aria-label={`${value} ${translate('stars')}`} aria-pressed={rating === value} onClick={() => setRating(value)}><Star size={23} fill={rating >= value ? 'currentColor' : 'none'} /></button>)}
            </div>
            <label className="form-label">{translate('Tell us a little more')}<textarea className="form-control" rows={3} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder={translate('What did you enjoy?')} /></label>
            {error && <ErrorBanner message={error} />}
            <button className="btn btn-forest" disabled={busy || rating === 0}>{busy ? translate('Sending feedback…') : translate('Send feedback')}</button>
          </form> : <p className="feedback-waiting">{translate('You can rate this order once it has been served.')}</p>}
      </section>
    </section>
  </div>;
}

function formatElapsedTime(createdAt: string, updatedAt: string, status: string, now: number): string {
  const placedAt = new Date(createdAt).getTime();
  const endedAt = ['Completed', 'Cancelled'].includes(status) ? new Date(updatedAt).getTime() : now;
  if (!Number.isFinite(placedAt) || !Number.isFinite(endedAt)) return '00:00:00';
  const elapsedSeconds = Math.max(0, Math.floor((endedAt - placedAt) / 1000));
  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const seconds = elapsedSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}
