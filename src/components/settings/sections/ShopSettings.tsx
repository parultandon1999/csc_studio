import { Store, Phone, IndianRupee, FileText } from "lucide-react";
import { useStudio } from "@/lib/studio/store";
import { SettingCard } from "../SettingCard";
import { persistShop } from "@/lib/studio/store";

export function ShopSettings() {
  const shop = useStudio((s) => s.shop);

  const updateShop = (updates: Partial<typeof shop>) => {
    const newShop = { ...shop, ...updates };
    useStudio.getState().patch({ shop: newShop });
    persistShop(newShop);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-1 text-xl font-semibold">Shop Details</h2>
        <p className="text-sm text-muted-foreground">
          Configure your shop information for print sheets and invoices
        </p>
      </div>

      <SettingCard
        icon={Store}
        title="Shop Name"
        description="Your shop or business name that appears on print sheets"
      >
        <input
          type="text"
          value={shop.name}
          onChange={(e) => updateShop({ name: e.target.value })}
          placeholder="Enter your shop name"
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </SettingCard>

      <SettingCard
        icon={Phone}
        title="Contact Number"
        description="Phone number displayed on print sheets"
      >
        <input
          type="tel"
          value={shop.phone}
          onChange={(e) => updateShop({ phone: e.target.value })}
          placeholder="Enter your phone number"
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </SettingCard>

      <SettingCard
        icon={IndianRupee}
        title="Rate per Sheet"
        description="Default printing rate in rupees for billing calculations"
      >
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
          <input
            type="number"
            min="0"
            step="0.5"
            value={shop.rate}
            onChange={(e) => updateShop({ rate: parseFloat(e.target.value) || 0 })}
            className="w-full rounded-lg border border-input bg-background py-2 pl-7 pr-3 text-sm transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
      </SettingCard>

      <SettingCard
        icon={FileText}
        title="Footer on Print Sheet"
        description="Display shop details at the bottom of each print sheet"
      >
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card p-3 transition-colors hover:bg-muted">
          <div>
            <div className="font-medium text-sm">Show footer on sheets</div>
            <div className="text-2xs text-muted-foreground">Include shop name, phone, and billing info</div>
          </div>
          <input
            type="checkbox"
            checked={shop.footerOnSheet}
            onChange={(e) => updateShop({ footerOnSheet: e.target.checked })}
            className="size-4 cursor-pointer accent-primary"
          />
        </label>
      </SettingCard>

      <div className="rounded-lg border border-border bg-muted/50 p-4">
        <h3 className="mb-2 font-medium text-sm">Preview</h3>
        <div className="rounded border border-border bg-card p-3 text-xs">
          <div className="font-medium">{shop.name || "Your Shop Name"}</div>
          <div className="text-muted-foreground">{shop.phone || "Your Phone Number"}</div>
          <div className="mt-1 text-muted-foreground">Rate: ₹{shop.rate.toFixed(2)} per sheet</div>
        </div>
      </div>
    </div>
  );
}
