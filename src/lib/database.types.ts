// Generated from the Supabase schema (supabase gen types). Regenerate after changing the database.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      marketing_contacts: {
        Row: {
          allowed_at: string | null
          business_id: string
          channel: string
          contact: string
          created_at: string
          stop_reason: string | null
          stopped_at: string | null
          token: string
        }
        Insert: {
          allowed_at?: string | null
          business_id: string
          channel: string
          contact: string
          created_at?: string
          stop_reason?: string | null
          stopped_at?: string | null
          token?: string
        }
        Update: Partial<Database["public"]["Tables"]["marketing_contacts"]["Insert"]>
        Relationships: []
      }
      campaigns: {
        Row: {
          audience: string
          business_id: string
          created_at: string
          email_body: string
          email_subject: string
          finished_at: string | null
          id: string
          max_people: number | null
          name: string
          picked: string[]
          problem: string | null
          scheduled_at: string | null
          sms_body: string
          sms_without_email: boolean
          started_at: string | null
          status: string
          updated_at: string
          use_email: boolean
          use_sms: boolean
        }
        Insert: {
          audience?: string
          business_id: string
          created_at?: string
          email_body?: string
          email_subject?: string
          finished_at?: string | null
          id?: string
          max_people?: number | null
          name: string
          picked?: string[]
          problem?: string | null
          scheduled_at?: string | null
          sms_body?: string
          sms_without_email?: boolean
          started_at?: string | null
          status?: string
          updated_at?: string
          use_email?: boolean
          use_sms?: boolean
        }
        Update: Partial<Database["public"]["Tables"]["campaigns"]["Insert"]>
        Relationships: []
      }
      campaign_batches: {
        Row: {
          brevo_campaign_id: number | null
          business_id: string
          campaign_id: string
          created_at: string
          id: string
          sent_at: string | null
        }
        Insert: {
          brevo_campaign_id?: number | null
          business_id: string
          campaign_id: string
          created_at?: string
          id?: string
          sent_at?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["campaign_batches"]["Insert"]>
        Relationships: []
      }
      campaign_recipients: {
        Row: {
          batch_id: string | null
          business_id: string
          campaign_id: string
          channel: string
          claimed_at: string | null
          clicked_at: string | null
          contact: string
          error: string | null
          id: string
          name: string
          opened_at: string | null
          position: number
          sent_at: string | null
          shopify_customer_id: number | null
          status: string
          stopped_at: string | null
        }
        Insert: {
          batch_id?: string | null
          business_id: string
          campaign_id: string
          channel: string
          claimed_at?: string | null
          clicked_at?: string | null
          contact: string
          error?: string | null
          id?: string
          name?: string
          opened_at?: string | null
          position: number
          sent_at?: string | null
          shopify_customer_id?: number | null
          status?: string
          stopped_at?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["campaign_recipients"]["Insert"]>
        Relationships: []
      }
      customers: {
        Row: {
          id: string
          business_id: string
          shopify_customer_id: number
          name: string
          email: string | null
          phone: string | null
          address: string
          city: string
          address_phone: string | null
          note: string | null
          tags: string[]
          email_marketing: string
          sms_marketing: string
          shopify_created_at: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          business_id: string
          shopify_customer_id: number
          name?: string
          email?: string | null
          phone?: string | null
          address?: string
          city?: string
          address_phone?: string | null
          note?: string | null
          tags?: string[]
          email_marketing?: string
          sms_marketing?: string
          shopify_created_at: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Database["public"]["Tables"]["customers"]["Insert"]>
        Relationships: []
      }
      business_secrets: {
        Row: {
          business_id: string
          shopify_client_secret: string | null
          steadfast_api_key: string | null
          steadfast_secret_key: string | null
          resend_api_key: string | null
          resend_webhook_secret: string | null
          greenweb_token: string | null
          brevo_api_key: string | null
          brevo_webhook_token: string | null
          updated_at: string
        }
        Insert: {
          business_id: string
          shopify_client_secret?: string | null
          steadfast_api_key?: string | null
          steadfast_secret_key?: string | null
          resend_api_key?: string | null
          resend_webhook_secret?: string | null
          greenweb_token?: string | null
          brevo_api_key?: string | null
          brevo_webhook_token?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          shopify_client_secret?: string | null
          steadfast_api_key?: string | null
          steadfast_secret_key?: string | null
          resend_api_key?: string | null
          resend_webhook_secret?: string | null
          greenweb_token?: string | null
          brevo_api_key?: string | null
          brevo_webhook_token?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_secrets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_settings: {
        Row: {
          business_id: string
          event: string
          channel: string
          enabled: boolean
          enabled_at: string | null
          subject: string | null
          body: string | null
          updated_at: string
        }
        Insert: {
          business_id: string
          event: string
          channel: string
          enabled?: boolean
          enabled_at?: string | null
          subject?: string | null
          body?: string | null
          updated_at?: string
        }
        Update: Partial<Database["public"]["Tables"]["notification_settings"]["Insert"]>
        Relationships: []
      }
      messages: {
        Row: {
          id: string
          business_id: string
          order_id: string | null
          event: string
          channel: string
          recipient: string
          subject: string | null
          body: string
          status: string
          error: string | null
          provider_id: string | null
          is_test: boolean
          order_event_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          business_id: string
          order_id?: string | null
          order_event_id?: string | null
          event: string
          channel: string
          recipient: string
          subject?: string | null
          body: string
          status?: string
          error?: string | null
          provider_id?: string | null
          is_test?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Database["public"]["Tables"]["messages"]["Insert"]>
        Relationships: [
          {
            foreignKeyName: "messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_order_event_id_fkey"
            columns: ["order_event_id"]
            isOneToOne: false
            referencedRelation: "order_events"
            referencedColumns: ["id"]
          },
        ]
      }
      order_events: {
        Row: {
          id: string
          business_id: string
          order_id: string
          event: string
          amount: number | null
          created_at: string
          handled_at: string | null
        }
        Insert: {
          id?: string
          business_id: string
          order_id: string
          event: string
          amount?: number | null
          created_at?: string
          handled_at?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["order_events"]["Insert"]>
        Relationships: [
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          created_at: string
          id: string
          invoice_footer: string | null
          logo_url: string | null
          owner_avatar_url: string | null
          name: string
          order_email_from: string | null
          owner_id: string
          owner_name: string
          resend_connected: boolean
          greenweb_connected: boolean
          brevo_connected: boolean
          marketing_email_from: string | null
          shopify_client_id: string | null
          shopify_connected: boolean
          shopify_last_order_created_at: string | null
          shopify_store_domain: string | null
          steadfast_connected: boolean
          steadfast_initial_sync_at: string | null
          steadfast_rejections: string[]
          sync_started_at: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          invoice_footer?: string | null
          logo_url?: string | null
          owner_avatar_url?: string | null
          name: string
          owner_id: string
          owner_name: string
          order_email_from?: string | null
          resend_connected?: boolean
          greenweb_connected?: boolean
          brevo_connected?: boolean
          marketing_email_from?: string | null
          shopify_client_id?: string | null
          shopify_connected?: boolean
          shopify_last_order_created_at?: string | null
          shopify_store_domain?: string | null
          steadfast_connected?: boolean
          steadfast_initial_sync_at?: string | null
          steadfast_rejections?: string[]
          sync_started_at?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          invoice_footer?: string | null
          logo_url?: string | null
          owner_avatar_url?: string | null
          name?: string
          owner_id?: string
          owner_name?: string
          order_email_from?: string | null
          resend_connected?: boolean
          greenweb_connected?: boolean
          brevo_connected?: boolean
          marketing_email_from?: string | null
          shopify_client_id?: string | null
          shopify_connected?: boolean
          shopify_last_order_created_at?: string | null
          shopify_store_domain?: string | null
          steadfast_connected?: boolean
          steadfast_initial_sync_at?: string | null
          steadfast_rejections?: string[]
          sync_started_at?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      job_runs: {
        Row: {
          business_id: string
          file: string | null
          file_bytes: number | null
          finished_at: string
          id: string
          job: string
          message: string
          ok: boolean
        }
        Insert: {
          business_id: string
          file?: string | null
          file_bytes?: number | null
          finished_at?: string
          id?: string
          job: string
          message: string
          ok: boolean
        }
        Update: {
          business_id?: string
          file?: string | null
          file_bytes?: number | null
          finished_at?: string
          id?: string
          job?: string
          message?: string
          ok?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "job_runs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          delivered_at: string | null
          product_cost: number | null
          items_linked: boolean
          return_state: string | null
          returned_at: string | null
          kept_cost: number
          bkash_paid: number
          bkash_kept: number
          booked: Json | null
          history: Json | null
          usual_delivery: number | null
          shopify_paid_seen: boolean
          refund_due: number
          refunded: number
          refund_asked: number
          refund_replaced: number
          shopify_money: Json | null
          deleted_in_shopify_at: string | null
          changing_until: string | null
          address: string
          business_id: string
          city: string
          created_at: string
          customer_name: string
          customer_note: string | null
          delivery_charge: number
          discount: number
          email: string | null
          id: string
          items: Json
          order_number: string
          order_status: Database["public"]["Enums"]["order_status"]
          payment_status: Database["public"]["Enums"]["payment_status"]
          phone: string
          sent_to_steadfast_at: string | null
          shipping_title: string | null
          shopify_discount: number
          shopify_created_at: string
          shopify_order_id: number | null
          shopify_customer_id: number | null
          source: string
          steadfast_checked_at: string | null
          printed_at: string | null
          steadfast_consignment_id: number | null
          steadfast_status: string | null
          steadfast_tracking_code: string | null
          total_amount: number
          updated_at: string
        }
        Insert: {
          delivered_at?: string | null
          product_cost?: number | null
          items_linked?: boolean
          return_state?: string | null
          returned_at?: string | null
          kept_cost?: number
          bkash_paid?: number
          bkash_kept?: number
          booked?: Json | null
          history?: Json | null
          usual_delivery?: number | null
          shopify_paid_seen?: boolean
          refund_due?: number
          refunded?: number
          refund_asked?: number
          refund_replaced?: number
          shopify_money?: Json | null
          deleted_in_shopify_at?: string | null
          changing_until?: string | null
          address?: string
          business_id: string
          city?: string
          created_at?: string
          customer_name?: string
          customer_note?: string | null
          delivery_charge?: number
          discount?: number
          email?: string | null
          id?: string
          items?: Json
          order_number: string
          order_status?: Database["public"]["Enums"]["order_status"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          phone?: string
          sent_to_steadfast_at?: string | null
          shipping_title?: string | null
          shopify_discount?: number
          shopify_created_at: string
          shopify_order_id?: number | null
          shopify_customer_id?: number | null
          source?: string
          steadfast_checked_at?: string | null
          printed_at?: string | null
          steadfast_consignment_id?: number | null
          steadfast_status?: string | null
          steadfast_tracking_code?: string | null
          total_amount?: number
          updated_at?: string
        }
        Update: {
          delivered_at?: string | null
          product_cost?: number | null
          items_linked?: boolean
          return_state?: string | null
          returned_at?: string | null
          kept_cost?: number
          bkash_paid?: number
          bkash_kept?: number
          booked?: Json | null
          history?: Json | null
          usual_delivery?: number | null
          shopify_paid_seen?: boolean
          refund_due?: number
          refunded?: number
          refund_asked?: number
          refund_replaced?: number
          shopify_money?: Json | null
          deleted_in_shopify_at?: string | null
          changing_until?: string | null
          address?: string
          business_id?: string
          city?: string
          created_at?: string
          customer_name?: string
          customer_note?: string | null
          delivery_charge?: number
          discount?: number
          email?: string | null
          id?: string
          items?: Json
          order_number?: string
          order_status?: Database["public"]["Enums"]["order_status"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          phone?: string
          sent_to_steadfast_at?: string | null
          shipping_title?: string | null
          shopify_discount?: number
          shopify_created_at?: string
          shopify_order_id?: number | null
          shopify_customer_id?: number | null
          source?: string
          steadfast_checked_at?: string | null
          printed_at?: string | null
          steadfast_consignment_id?: number | null
          steadfast_status?: string | null
          steadfast_tracking_code?: string | null
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_accounts: {
        Row: { id: string; business_id: string; name: string; opening_balance: number; position: number }
        Insert: { id?: string; business_id: string; name: string; opening_balance?: number; position?: number }
        Update: Partial<Database["public"]["Tables"]["finance_accounts"]["Insert"]>
        Relationships: []
      }
      finance_settings: {
        Row: {
          business_id: string
          starts_on: string
          opening_reserve: number
          partners: string[]
          payout_account_id: string | null
          bkash_account_id: string | null
          cost_when_sold_from: string
        }
        Insert: {
          business_id: string
          starts_on: string
          opening_reserve?: number
          partners?: string[]
          payout_account_id?: string | null
          bkash_account_id?: string | null
          cost_when_sold_from?: string
        }
        Update: Partial<Database["public"]["Tables"]["finance_settings"]["Insert"]>
        Relationships: []
      }
      finance_entries: {
        Row: {
          id: string
          business_id: string
          entry_date: string
          kind: string
          amount: number
          account_id: string | null
          to_account_id: string | null
          category: string | null
          person: string | null
          product_cost: number | null
          order_id: string | null
          payout_id: string | null
          purchase_id: string | null
          note: string | null
          auto: boolean
          source: string
          counts_in: string | null
          month: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          business_id: string
          entry_date: string
          kind: string
          amount: number
          account_id?: string | null
          to_account_id?: string | null
          category?: string | null
          person?: string | null
          product_cost?: number | null
          order_id?: string | null
          payout_id?: string | null
          purchase_id?: string | null
          note?: string | null
          auto?: boolean
          source?: string
          counts_in?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["finance_entries"]["Insert"]>
        Relationships: []
      }
      products: {
        Row: {
          id: string
          business_id: string
          shopify_product_id: number
          shopify_variant_id: number
          inventory_item_id: number
          title: string
          variant_title: string | null
          product_type: string
          status: string
          price: number
          compare_at_price: number | null
          cost: number | null
          stock: number
          committed: number
          low_stock_at: number
          image_url: string | null
          handle: string | null
          tags: string[]
          description: string
          shopify_created_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          business_id: string
          shopify_product_id: number
          shopify_variant_id: number
          inventory_item_id: number
          title: string
          status: string
          low_stock_at?: number
          stock?: number
        }
        Update: Partial<Database["public"]["Tables"]["products"]["Insert"]>
        Relationships: []
      }
      purchases: {
        Row: {
          id: string
          business_id: string
          supplier: string
          purchased_on: string
          extra_cost: number
          note: string | null
          created_at: string
        }
        Insert: {
          id?: string
          business_id: string
          supplier: string
          purchased_on: string
          extra_cost?: number
          note?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["purchases"]["Insert"]>
        Relationships: []
      }
      purchase_items: {
        Row: {
          id: string
          business_id: string
          purchase_id: string
          product_id: string
          quantity: number
          received: number
          unit_cost: number
        }
        Insert: { id?: string; business_id: string; purchase_id: string; product_id: string; quantity: number; unit_cost: number }
        Update: Partial<Database["public"]["Tables"]["purchase_items"]["Insert"]>
        Relationships: [
          {
            foreignKeyName: "purchase_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_moves: {
        Row: {
          id: string
          business_id: string
          product_id: string
          change: number
          kind: string
          unit_cost: number | null
          old_cost: number | null
          batch: string | null
          order_id: string | null
          purchase_id: string | null
          note: string | null
          created_at: string
        }
        Insert: {
          business_id: string
          product_id: string
          change: number
          kind: string
          unit_cost?: number | null
          note?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["stock_moves"]["Insert"]>
        Relationships: [
          {
            foreignKeyName: "stock_moves_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_moves_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_moves_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_old_sales: {
        Row: { id: string; business_id: string; month: string; paid_on: string; order_number: string; amount: number }
        Insert: { id?: string; business_id: string; month: string; paid_on: string; order_number: string; amount: number }
        Update: Partial<Database["public"]["Tables"]["finance_old_sales"]["Insert"]>
        Relationships: []
      }
      steadfast_payouts: {
        Row: {
          business_id: string
          cod_charge: number
          collected: number
          delivery_charges: number
          id: string
          method: string | null
          paid_at: string | null
          parcels: number
          payment_id: string
          received: number
          status_label: string
          steadfast_created_at: string | null
          synced_at: string
        }
        Insert: {
          business_id: string
          cod_charge?: number
          collected?: number
          delivery_charges?: number
          id?: string
          method?: string | null
          paid_at?: string | null
          parcels?: number
          payment_id: string
          received?: number
          status_label: string
          steadfast_created_at?: string | null
          synced_at?: string
        }
        Update: Partial<Database["public"]["Tables"]["steadfast_payouts"]["Insert"]>
        Relationships: []
      }
      steadfast_payout_items: {
        Row: {
          business_id: string
          delivery_charge: number
          cod_charge: number
          cod_amount: number
          consignment_id: number
          delivery_status: string
          id: string
          invoice: string
          order_id: string | null
          payout_id: string
        }
        Insert: {
          business_id: string
          delivery_charge?: number
          cod_charge?: number
          cod_amount?: number
          consignment_id: number
          delivery_status: string
          id?: string
          invoice: string
          order_id?: string | null
          payout_id: string
        }
        Update: Partial<Database["public"]["Tables"]["steadfast_payout_items"]["Insert"]>
        Relationships: [
          {
            foreignKeyName: "steadfast_payout_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "steadfast_payout_items_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "steadfast_payouts"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      campaign_results: {
        Row: {
          amount: number
          business_id: string
          campaign_id: string
          channel: string
          clicked: number
          complained: number
          delivered: number
          failed: number
          opened: number
          orders: number
          people: number
          sent: number
          stopped: number
          waiting: number
        }
        Relationships: []
      }
      order_money_to_send: {
        Row: {
          order_id: string
          business_id: string
          shopify_order_id: number
          sent: Json | null
          wanted: Json | null
        }
        Relationships: []
      }
      order_money: {
        Row: {
          order_id: string
          business_id: string
          order_number: string
          delivered: boolean
          pr: boolean
          in_payout: boolean
          money_date: string
          collected: number
          delivery_fee: number
          cod_fee: number
          cost: number | null
          received: number
          profit: number
        }
        Relationships: []
      }
      finance_order_months: {
        Row: {
          business_id: string
          month: string
          delivered: number
          returned: number
          collected: number
          delivery_fee: number
          cod_fee: number
          cost: number
          missing_cost: number
          pr_orders: number
          pr_cost: number
        }
        Relationships: []
      }
      finance_entry_months: {
        Row: {
          business_id: string
          month: string
          kind: string
          category: string | null
          person: string | null
          entries: number
          amount: number
          product_cost: number
        }
        Relationships: []
      }
      customer_list: {
        Row: {
          id: string
          business_id: string
          shopify_customer_id: number
          name: string
          email: string | null
          phone: string | null
          address: string
          city: string
          address_phone: string | null
          note: string | null
          tags: string[]
          email_marketing: string
          sms_marketing: string
          shopify_created_at: string
          created_at: string
          updated_at: string
          orders: number
          cancelled: number
          spent: number
          last_order_at: string | null
          customer_since: string
        }
        Relationships: []
      }
      customer_totals: {
        Row: { business_id: string; customers: number; returning_customers: number; no_orders: number; subscribers: number }
        Relationships: []
      }
      product_list: {
        Row: {
          id: string
          business_id: string
          shopify_product_id: number
          shopify_variant_id: number
          title: string
          variant_title: string | null
          product_type: string
          status: string
          price: number
          compare_at_price: number | null
          cost: number | null
          stock: number
          committed: number
          low_stock_at: number
          image_url: string | null
          shopify_created_at: string | null
          stock_state: string
          sold_30: number
          sold: number
          stock_value: number
        }
        Relationships: []
      }
      product_totals: {
        Row: {
          business_id: string
          products: number
          pieces: number
          cost_value: number
          sale_value: number
          sold_out: number
          low: number
          no_cost: number
        }
        Relationships: []
      }
      purchase_list: {
        Row: {
          id: string
          business_id: string
          supplier: string
          purchased_on: string
          extra_cost: number
          note: string | null
          created_at: string
          pieces: number
          received: number
          total: number
          paid: number
        }
        Relationships: []
      }
      stock_loss_months: {
        Row: { business_id: string; month: string; amount: number }
        Relationships: []
      }
      finance_old_months: {
        Row: { business_id: string; month: string; orders: number; amount: number }
        Relationships: []
      }
      finance_balances: {
        Row: { id: string; business_id: string; name: string; position: number; balance: number }
        Relationships: []
      }
    }
    Functions: {
      backup_tables: {
        Args: never
        Returns: { table_name: string; key_column: string; row_count: number }[]
      }
      record_stock: { Args: { business: string; batch_id: string; moves: Json }; Returns: undefined }
      receive_purchase: { Args: { purchase: string; batch_id: string; lines: Json }; Returns: undefined }
      undo_stock: { Args: { batch_id: string }; Returns: undefined }
      settle_stock: { Args: { business: string; levels: Json; move_kind?: string; for_order?: string }; Returns: number }
      sync_products: { Args: { business: string; rows: Json; everything?: boolean }; Returns: number }
      link_order_customers: { Args: { business: string; links: Json }; Returns: number }
      marketing_reach: {
        Args: { business: string }
        Returns: { audience: string; emails: number; phones: number; phones_without_email: number }[]
      }
      marketing_people: {
        Args: { business: string; who: string; picked?: string[] }
        Returns: {
          channel: string
          contact: string
          name: string
          shopify_customer_id: number | null
          has_email: boolean
          last_order_at: string | null
        }[]
      }
      start_campaign: { Args: { campaign: string }; Returns: boolean }
      take_recipients: {
        Args: { campaign: string; on_channel: string; how_many: number; in_batch?: string }
        Returns: { id: string; contact: string; name: string; token: string | null }[]
      }
      split_payout_charges: { Args: { payout: string }; Returns: undefined }
    }
    Enums: {
      order_status: "pending" | "hold" | "processing" | "complete" | "cancelled"
      payment_status: "unpaid" | "paid_bkash" | "paid_cod" | "voided" | "refunded" | "partially_refunded" | "delivery_paid"
    }
    CompositeTypes: { [_ in never]: never }
  }
}

export type OrderRow = Database["public"]["Tables"]["orders"]["Row"]
export type BusinessRow = Database["public"]["Tables"]["businesses"]["Row"]
export type OrderStatus = Database["public"]["Enums"]["order_status"]
export type PaymentStatus = Database["public"]["Enums"]["payment_status"]
export type PayoutRow = Database["public"]["Tables"]["steadfast_payouts"]["Row"]
export type PayoutItemRow = Database["public"]["Tables"]["steadfast_payout_items"]["Row"]
export type JobRunRow = Database["public"]["Tables"]["job_runs"]["Row"]
export type FinanceEntryRow = Database["public"]["Tables"]["finance_entries"]["Row"]
export type FinanceSettingsRow = Database["public"]["Tables"]["finance_settings"]["Row"]
export type OrderMonthRow = Database["public"]["Views"]["finance_order_months"]["Row"]
export type OldMonthRow = Database["public"]["Views"]["finance_old_months"]["Row"]
export type EntryMonthRow = Database["public"]["Views"]["finance_entry_months"]["Row"]
export type OrderMoneyRow = Database["public"]["Views"]["order_money"]["Row"]
export type ProductRow = Database["public"]["Tables"]["products"]["Row"]
export type PurchaseRow = Database["public"]["Tables"]["purchases"]["Row"]
export type PurchaseItemRow = Database["public"]["Tables"]["purchase_items"]["Row"]
export type StockMoveRow = Database["public"]["Tables"]["stock_moves"]["Row"]
export type ProductListRow = Database["public"]["Views"]["product_list"]["Row"]
export type PurchaseListRow = Database["public"]["Views"]["purchase_list"]["Row"]
export type CustomerListRow = Database["public"]["Views"]["customer_list"]["Row"]
export type OrderEventRow = Database["public"]["Tables"]["order_events"]["Row"]
export type MessageRow = Database["public"]["Tables"]["messages"]["Row"]
export type CampaignRow = Database["public"]["Tables"]["campaigns"]["Row"]
export type CampaignRecipientRow = Database["public"]["Tables"]["campaign_recipients"]["Row"]
export type CampaignResultRow = Database["public"]["Views"]["campaign_results"]["Row"]
