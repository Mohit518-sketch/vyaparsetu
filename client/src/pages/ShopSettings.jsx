import { useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useToast } from '../lib/toast.jsx';
import ShopForm from './ShopForm.jsx';

export default function ShopSettings() {
  const { shop, setShop } = useOutletContext(); const toast = useToast();
  return <ShopForm initial={shop} submitLabel="Save changes" onSubmit={async body => { setShop(await api('/shops/mine', { method: 'PATCH', body })); toast('Shop settings saved', 'ok'); }} />;
}
