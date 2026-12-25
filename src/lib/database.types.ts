// Generated from the Supabase schema (supabase gen types). Regenerate after changing the database.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      business_secrets: {
        Row: {
          business_id: string
          shopify_client_secret: string | null
          steadfast_api_key: string | null
          steadfast_secret_key: string | null
          updated_at: string
        }
        Insert: {
          business_id: string
          shopify_client_secret?: string | null
          steadfast_api_key?: string | null
          steadfast_secret_key?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          shopify_client_secret?: string | null
          steadfast_api_key?: string | null
          steadfast_secret_key?: string | null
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
      businesses: {
        Row: {
          created_at: string
          id: string
          invoice_footer: string | null
          logo_url: string | null
          owner_avatar_url: string | null
          name: string
          owner_id: string
          owner_name: string
          shopify_client_id: string | null
          shopify_connected: boolean
          shopify_last_order_created_at: string | null
          shopify_store_domain: string | null
          steadfast_connected: boolean
          steadfast_initial_sync_at: string | null
          steadfast_rejections: string[]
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
          shopify_client_id?: string | null
          shopify_connected?: boolean
          shopify_last_order_created_at?: string | null
          shopify_store_domain?: string | null
          steadfast_connected?: boolean
          steadfast_initial_sync_at?: string | null
          steadfast_rejections?: string[]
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
          shopify_client_id?: string | null
          shopify_connected?: boolean
          shopify_last_order_created_at?: string | null
          shopify_store_domain?: string | null
          steadfast_connected?: boolean
          steadfast_initial_sync_at?: string | null
          steadfast_rejections?: string[]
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
    Views: { [_ in never]: never }
    Functions: {
      backup_tables: {
        Args: never
        Returns: { table_name: string; key_column: string; row_count: number }[]
      }
    }
    Enums: {
      order_status: "pending" | "hold" | "processing" | "complete" | "cancelled"
      payment_status: "unpaid" | "paid_bkash" | "paid_cod" | "voided" | "refunded" | "partially_refunded"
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
