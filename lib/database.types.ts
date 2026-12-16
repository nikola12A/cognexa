export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      ai_usage: {
        Row: {
          kind: string
          period: string
          tenant_id: string
          used: number
        }
        Insert: {
          kind: string
          period: string
          tenant_id: string
          used?: number
        }
        Update: {
          kind?: string
          period?: string
          tenant_id?: string
          used?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      app_users: {
        Row: {
          active: boolean
          code_hash: string
          code_hint: string
          created_at: string
          created_by: string | null
          id: string
          last_login_at: string | null
          name: string
          role: string
          session_epoch: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          code_hash: string
          code_hint?: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_login_at?: string | null
          name: string
          role: string
          session_epoch?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          code_hash?: string
          code_hint?: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_login_at?: string | null
          name?: string
          role?: string
          session_epoch?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_users_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_users_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      auth_failures: {
        Row: {
          created_at: string
          id: number
          key_hash: string
        }
        Insert: {
          created_at?: string
          id?: never
          key_hash: string
        }
        Update: {
          created_at?: string
          id?: never
          key_hash?: string
        }
        Relationships: []
      }
      chunks: {
        Row: {
          char_end: number | null
          char_start: number | null
          chunk_index: number
          content: string
          content_hash: string | null
          content_norm: string | null
          content_tsv: unknown
          created_at: string
          document_id: string
          embedding: string | null
          embedding_dims: number
          embedding_model: string
          heading_path: string | null
          id: string
          page_from: number | null
          page_to: number | null
          tenant_id: string
          token_count: number
        }
        Insert: {
          char_end?: number | null
          char_start?: number | null
          chunk_index: number
          content: string
          content_hash?: string | null
          content_norm?: string | null
          content_tsv?: unknown
          created_at?: string
          document_id: string
          embedding?: string | null
          embedding_dims?: number
          embedding_model?: string
          heading_path?: string | null
          id?: string
          page_from?: number | null
          page_to?: number | null
          tenant_id: string
          token_count: number
        }
        Update: {
          char_end?: number | null
          char_start?: number | null
          chunk_index?: number
          content?: string
          content_hash?: string | null
          content_norm?: string | null
          content_tsv?: unknown
          created_at?: string
          document_id?: string
          embedding?: string | null
          embedding_dims?: number
          embedding_model?: string
          heading_path?: string | null
          id?: string
          page_from?: number | null
          page_to?: number | null
          tenant_id?: string
          token_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "chunks_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chunks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          name: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          name: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          name?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          byte_size: number
          char_count: number | null
          chunk_count: number
          client_id: string
          content_hash: string | null
          created_at: string
          error_message: string | null
          filename: string
          id: string
          language: string | null
          mime_type: string
          page_count: number | null
          processed_at: string | null
          status: Database["public"]["Enums"]["document_status"]
          storage_bucket: string
          storage_path: string
          tenant_id: string
          title: string
          updated_at: string
        }
        Insert: {
          byte_size: number
          char_count?: number | null
          chunk_count?: number
          client_id: string
          content_hash?: string | null
          created_at?: string
          error_message?: string | null
          filename: string
          id?: string
          language?: string | null
          mime_type: string
          page_count?: number | null
          processed_at?: string | null
          status?: Database["public"]["Enums"]["document_status"]
          storage_bucket?: string
          storage_path: string
          tenant_id: string
          title: string
          updated_at?: string
        }
        Update: {
          byte_size?: number
          char_count?: number | null
          chunk_count?: number
          client_id?: string
          content_hash?: string | null
          created_at?: string
          error_message?: string | null
          filename?: string
          id?: string
          language?: string | null
          mime_type?: string
          page_count?: number | null
          processed_at?: string | null
          status?: Database["public"]["Enums"]["document_status"]
          storage_bucket?: string
          storage_path?: string
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      signup_log: {
        Row: {
          created_at: string
          id: number
          key_hash: string
          tenant_id: string | null
        }
        Insert: {
          created_at?: string
          id?: never
          key_hash: string
          tenant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: never
          key_hash?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signup_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          active: boolean
          business_type: string
          contact_email: string
          contact_name: string
          contact_phone: string
          created_at: string
          food_service_profile: boolean
          id: string
          name: string
          paid_until: string | null
          plan: string
          signup_source: string
          trial_ends_at: string
        }
        Insert: {
          active?: boolean
          business_type?: string
          contact_email?: string
          contact_name?: string
          contact_phone?: string
          created_at?: string
          food_service_profile?: boolean
          id?: string
          name: string
          paid_until?: string | null
          plan?: string
          signup_source?: string
          trial_ends_at?: string
        }
        Update: {
          active?: boolean
          business_type?: string
          contact_email?: string
          contact_name?: string
          contact_phone?: string
          created_at?: string
          food_service_profile?: boolean
          id?: string
          name?: string
          paid_until?: string | null
          plan?: string
          signup_source?: string
          trial_ends_at?: string
        }
        Relationships: []
      }
      wh_articles: {
        Row: {
          active: boolean
          barcode: string
          category: string
          code: string
          created_at: string
          id: string
          min_stock: number
          name: string
          storage: string
          tenant_id: string
          unit: string
          updated_at: string
          vat_rate: number
        }
        Insert: {
          active?: boolean
          barcode?: string
          category?: string
          code: string
          created_at?: string
          id?: string
          min_stock?: number
          name: string
          storage?: string
          tenant_id: string
          unit?: string
          updated_at?: string
          vat_rate?: number
        }
        Update: {
          active?: boolean
          barcode?: string
          category?: string
          code?: string
          created_at?: string
          id?: string
          min_stock?: number
          name?: string
          storage?: string
          tenant_id?: string
          unit?: string
          updated_at?: string
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "wh_articles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_companies: {
        Row: {
          address: string
          city: string
          created_at: string
          eik: string
          email: string
          id: string
          name: string
          phone: string
          representative: string
          tenant_id: string
          updated_at: string
          vat_number: string
        }
        Insert: {
          address?: string
          city?: string
          created_at?: string
          eik?: string
          email?: string
          id?: string
          name: string
          phone?: string
          representative?: string
          tenant_id: string
          updated_at?: string
          vat_number?: string
        }
        Update: {
          address?: string
          city?: string
          created_at?: string
          eik?: string
          email?: string
          id?: string
          name?: string
          phone?: string
          representative?: string
          tenant_id?: string
          updated_at?: string
          vat_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_companies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_counterparties: {
        Row: {
          active: boolean
          address: string
          bank: string
          bic: string
          city: string
          contact_person: string
          correspondence_address: string
          country: string
          created_at: string
          credit_limit: number
          currency: string
          discount_percent: number
          eik: string
          email: string
          iban: string
          id: string
          name: string
          notes: string
          payment_method: string
          payment_term_days: number
          person_type: string
          phone: string
          price_list: string
          representative: string
          role: string
          tenant_id: string
          updated_at: string
          vat_number: string
          website: string
        }
        Insert: {
          active?: boolean
          address?: string
          bank?: string
          bic?: string
          city?: string
          contact_person?: string
          correspondence_address?: string
          country?: string
          created_at?: string
          credit_limit?: number
          currency?: string
          discount_percent?: number
          eik?: string
          email?: string
          iban?: string
          id?: string
          name: string
          notes?: string
          payment_method?: string
          payment_term_days?: number
          person_type?: string
          phone?: string
          price_list?: string
          representative?: string
          role?: string
          tenant_id: string
          updated_at?: string
          vat_number?: string
          website?: string
        }
        Update: {
          active?: boolean
          address?: string
          bank?: string
          bic?: string
          city?: string
          contact_person?: string
          correspondence_address?: string
          country?: string
          created_at?: string
          credit_limit?: number
          currency?: string
          discount_percent?: number
          eik?: string
          email?: string
          iban?: string
          id?: string
          name?: string
          notes?: string
          payment_method?: string
          payment_term_days?: number
          person_type?: string
          phone?: string
          price_list?: string
          representative?: string
          role?: string
          tenant_id?: string
          updated_at?: string
          vat_number?: string
          website?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_counterparties_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_event_lines: {
        Row: {
          event_id: string
          line_no: number
          quantity: number
          recipe_code: string
          recipe_id: string | null
          recipe_name: string
          tenant_id: string
          unit: string
        }
        Insert: {
          event_id: string
          line_no: number
          quantity: number
          recipe_code: string
          recipe_id?: string | null
          recipe_name: string
          tenant_id: string
          unit: string
        }
        Update: {
          event_id?: string
          line_no?: number
          quantity?: number
          recipe_code?: string
          recipe_id?: string | null
          recipe_name?: string
          tenant_id?: string
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_event_lines_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "wh_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_event_lines_tenant_id_event_id_fkey"
            columns: ["tenant_id", "event_id"]
            isOneToOne: false
            referencedRelation: "wh_events"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "wh_event_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_events: {
        Row: {
          created_at: string
          created_by: string | null
          event_date: string
          guests: number | null
          id: string
          materials: Json
          note: string
          reserve_pct: number
          tenant_id: string
          warehouse_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          event_date: string
          guests?: number | null
          id: string
          materials: Json
          note?: string
          reserve_pct?: number
          tenant_id: string
          warehouse_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_date?: string
          guests?: number | null
          id?: string
          materials?: Json
          note?: string
          reserve_pct?: number
          tenant_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_events_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "wh_inbox_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_events_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "wh_warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_inbox_items: {
        Row: {
          ai_confidence: string | null
          ai_kind: string | null
          ai_reason: string
          byte_size: number | null
          created_at: string
          created_by: string | null
          created_by_name: string
          decided_at: string | null
          decided_by: string | null
          decided_by_name: string
          extracted: Json | null
          file_name: string
          file_path: string | null
          id: string
          kind: string
          mime_type: string | null
          original_text: string | null
          receipt_id: string | null
          sale_id: string | null
          source: string
          status: string
          tenant_id: string
          title: string
          updated_at: string
          warnings: Json
        }
        Insert: {
          ai_confidence?: string | null
          ai_kind?: string | null
          ai_reason?: string
          byte_size?: number | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_name?: string
          extracted?: Json | null
          file_name?: string
          file_path?: string | null
          id?: string
          kind?: string
          mime_type?: string | null
          original_text?: string | null
          receipt_id?: string | null
          sale_id?: string | null
          source: string
          status?: string
          tenant_id: string
          title?: string
          updated_at?: string
          warnings?: Json
        }
        Update: {
          ai_confidence?: string | null
          ai_kind?: string | null
          ai_reason?: string
          byte_size?: number | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_name?: string
          extracted?: Json | null
          file_name?: string
          file_path?: string | null
          id?: string
          kind?: string
          mime_type?: string | null
          original_text?: string | null
          receipt_id?: string | null
          sale_id?: string | null
          source?: string
          status?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          warnings?: Json
        }
        Relationships: [
          {
            foreignKeyName: "wh_inbox_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_inbox_items_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_inbox_items_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "wh_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_inbox_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "wh_sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_inbox_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_purchase_requests: {
        Row: {
          article_id: string
          created_at: string
          decided_at: string | null
          decision_note: string
          event_id: string | null
          expected_date: string | null
          id: string
          note: string
          ordered_quantity: number | null
          quantity: number
          received_at: string | null
          requested_by: string
          requested_role: string
          status: string
          supplier_id: string | null
          tenant_id: string
          trigger_stock: number | null
          updated_at: string
          warehouse_id: string
        }
        Insert: {
          article_id: string
          created_at?: string
          decided_at?: string | null
          decision_note?: string
          event_id?: string | null
          expected_date?: string | null
          id?: string
          note?: string
          ordered_quantity?: number | null
          quantity: number
          received_at?: string | null
          requested_by: string
          requested_role: string
          status?: string
          supplier_id?: string | null
          tenant_id: string
          trigger_stock?: number | null
          updated_at?: string
          warehouse_id: string
        }
        Update: {
          article_id?: string
          created_at?: string
          decided_at?: string | null
          decision_note?: string
          event_id?: string | null
          expected_date?: string | null
          id?: string
          note?: string
          ordered_quantity?: number | null
          quantity?: number
          received_at?: string | null
          requested_by?: string
          requested_role?: string
          status?: string
          supplier_id?: string | null
          tenant_id?: string
          trigger_stock?: number | null
          updated_at?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_purchase_requests_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "wh_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_purchase_requests_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "wh_counterparties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_purchase_requests_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_purchase_requests_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "wh_warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_request_event"
            columns: ["tenant_id", "event_id"]
            isOneToOne: false
            referencedRelation: "wh_events"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      wh_receipt_lines: {
        Row: {
          article_id: string
          batch: string
          expiry_date: string | null
          id: string
          line_no: number
          quantity: number
          receipt_id: string
          tenant_id: string
          unit_price: number
        }
        Insert: {
          article_id: string
          batch?: string
          expiry_date?: string | null
          id?: string
          line_no: number
          quantity: number
          receipt_id: string
          tenant_id: string
          unit_price: number
        }
        Update: {
          article_id?: string
          batch?: string
          expiry_date?: string | null
          id?: string
          line_no?: number
          quantity?: number
          receipt_id?: string
          tenant_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "wh_receipt_lines_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "wh_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_receipt_lines_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "wh_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_receipt_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_receipts: {
        Row: {
          created_at: string
          doc_date: string
          doc_type: string
          due_date: string | null
          file_name: string | null
          file_path: string | null
          id: string
          notes: string
          number: string
          source: string
          status: string
          supplier_id: string
          tenant_id: string
          updated_at: string
          vat_rate: number
          warehouse_id: string
        }
        Insert: {
          created_at?: string
          doc_date: string
          doc_type?: string
          due_date?: string | null
          file_name?: string | null
          file_path?: string | null
          id?: string
          notes?: string
          number: string
          source?: string
          status?: string
          supplier_id: string
          tenant_id: string
          updated_at?: string
          vat_rate?: number
          warehouse_id: string
        }
        Update: {
          created_at?: string
          doc_date?: string
          doc_type?: string
          due_date?: string | null
          file_name?: string | null
          file_path?: string | null
          id?: string
          notes?: string
          number?: string
          source?: string
          status?: string
          supplier_id?: string
          tenant_id?: string
          updated_at?: string
          vat_rate?: number
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_receipts_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "wh_counterparties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_receipts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_receipts_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "wh_warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_recipe_calculations: {
        Row: {
          complete: boolean
          created_at: string
          created_by: string | null
          created_by_name: string
          id: string
          note: string
          per_unit: number
          recipe_id: string
          recipe_version_id: string
          snapshot: Json
          target_qty: number
          tenant_id: string
          total: number
          version_no: number
        }
        Insert: {
          complete: boolean
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          id?: string
          note?: string
          per_unit: number
          recipe_id: string
          recipe_version_id: string
          snapshot: Json
          target_qty: number
          tenant_id: string
          total: number
          version_no: number
        }
        Update: {
          complete?: boolean
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          id?: string
          note?: string
          per_unit?: number
          recipe_id?: string
          recipe_version_id?: string
          snapshot?: Json
          target_qty?: number
          tenant_id?: string
          total?: number
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "wh_recipe_calculations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_calculations_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "wh_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_calculations_recipe_version_id_fkey"
            columns: ["recipe_version_id"]
            isOneToOne: false
            referencedRelation: "wh_recipe_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_calculations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_recipe_lines: {
        Row: {
          article_id: string | null
          child_recipe_id: string | null
          created_at: string
          id: string
          kind: string
          losses: Json
          name: string
          note: string
          position: number
          qty_mode: string
          quantity: number
          rate: number | null
          recipe_id: string
          tenant_id: string
          unit: string
        }
        Insert: {
          article_id?: string | null
          child_recipe_id?: string | null
          created_at?: string
          id?: string
          kind: string
          losses?: Json
          name?: string
          note?: string
          position: number
          qty_mode?: string
          quantity: number
          rate?: number | null
          recipe_id: string
          tenant_id: string
          unit?: string
        }
        Update: {
          article_id?: string | null
          child_recipe_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          losses?: Json
          name?: string
          note?: string
          position?: number
          qty_mode?: string
          quantity?: number
          rate?: number | null
          recipe_id?: string
          tenant_id?: string
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_recipe_lines_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "wh_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_lines_child_recipe_id_fkey"
            columns: ["child_recipe_id"]
            isOneToOne: false
            referencedRelation: "wh_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_lines_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "wh_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_recipe_versions: {
        Row: {
          change_note: string
          created_at: string
          created_by: string | null
          created_by_name: string
          id: string
          recipe_id: string
          snapshot: Json
          tenant_id: string
          version_no: number
        }
        Insert: {
          change_note?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          id?: string
          recipe_id: string
          snapshot: Json
          tenant_id: string
          version_no: number
        }
        Update: {
          change_note?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          id?: string
          recipe_id?: string
          snapshot?: Json
          tenant_id?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "wh_recipe_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_versions_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "wh_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_recipe_versions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_recipes: {
        Row: {
          category: string
          code: string
          created_at: string
          description: string
          id: string
          name: string
          output_qty: number
          status: string
          tenant_id: string
          unit: string
          updated_at: string
        }
        Insert: {
          category?: string
          code: string
          created_at?: string
          description?: string
          id?: string
          name: string
          output_qty?: number
          status?: string
          tenant_id: string
          unit?: string
          updated_at?: string
        }
        Update: {
          category?: string
          code?: string
          created_at?: string
          description?: string
          id?: string
          name?: string
          output_qty?: number
          status?: string
          tenant_id?: string
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_recipes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_sale_lines: {
        Row: {
          id: string
          line_no: number
          quantity: number
          recipe_code: string
          recipe_id: string | null
          recipe_name: string
          sale_id: string
          tenant_id: string
          unit: string
          written_name: string
        }
        Insert: {
          id?: string
          line_no: number
          quantity: number
          recipe_code?: string
          recipe_id?: string | null
          recipe_name?: string
          sale_id: string
          tenant_id: string
          unit?: string
          written_name?: string
        }
        Update: {
          id?: string
          line_no?: number
          quantity?: number
          recipe_code?: string
          recipe_id?: string | null
          recipe_name?: string
          sale_id?: string
          tenant_id?: string
          unit?: string
          written_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_sale_lines_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "wh_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_sale_lines_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "wh_sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_sale_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_sales: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string
          id: string
          inbox_item_id: string | null
          note: string
          sale_date: string
          tenant_id: string
          warehouse_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          id?: string
          inbox_item_id?: string | null
          note?: string
          sale_date: string
          tenant_id: string
          warehouse_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          id?: string
          inbox_item_id?: string | null
          note?: string
          sale_date?: string
          tenant_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_sales_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_sales_inbox_item_id_fkey"
            columns: ["inbox_item_id"]
            isOneToOne: false
            referencedRelation: "wh_inbox_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_sales_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_sales_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "wh_warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_stock_issues: {
        Row: {
          article_id: string
          batch: string
          created_at: string
          id: string
          issue_date: string
          note: string
          quantity: number
          reason: string
          sale_id: string | null
          tenant_id: string
          warehouse_id: string
        }
        Insert: {
          article_id: string
          batch?: string
          created_at?: string
          id?: string
          issue_date: string
          note?: string
          quantity: number
          reason: string
          sale_id?: string | null
          tenant_id: string
          warehouse_id: string
        }
        Update: {
          article_id?: string
          batch?: string
          created_at?: string
          id?: string
          issue_date?: string
          note?: string
          quantity?: number
          reason?: string
          sale_id?: string | null
          tenant_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_stock_issues_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "wh_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_stock_issues_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "wh_sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_stock_issues_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_stock_issues_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "wh_warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_warehouses: {
        Row: {
          active: boolean
          address: string
          code: string
          company_id: string | null
          created_at: string
          id: string
          kind: string
          name: string
          operations: string[]
          phone: string
          responsible_person: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          address?: string
          code: string
          company_id?: string | null
          created_at?: string
          id?: string
          kind: string
          name: string
          operations?: string[]
          phone?: string
          responsible_person?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string
          code?: string
          company_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          name?: string
          operations?: string[]
          phone?: string
          responsible_person?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_warehouses_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "wh_companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_warehouses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_waste_norm_history: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          changed_by_name: string
          field: string
          id: number
          new_value: string
          norm_id: string | null
          old_value: string
          recipe_id: string | null
          tenant_id: string
        }
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string
          field?: string
          id?: never
          new_value?: string
          norm_id?: string | null
          old_value?: string
          recipe_id?: string | null
          tenant_id: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string
          field?: string
          id?: never
          new_value?: string
          norm_id?: string | null
          old_value?: string
          recipe_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wh_waste_norm_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_waste_norm_history_norm_id_fkey"
            columns: ["norm_id"]
            isOneToOne: false
            referencedRelation: "wh_waste_norms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_waste_norm_history_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "wh_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_waste_norm_history_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      wh_waste_norms: {
        Row: {
          article_id: string | null
          basis: string
          created_at: string
          created_by: string | null
          created_by_name: string
          doc_name: string
          doc_version: string
          end_state: string
          id: string
          introduced_on: string | null
          loss_type: string
          note: string
          percent: number
          product_group: string
          publisher: string
          source_type: string
          stage: string
          start_state: string
          status: string
          tenant_id: string
          unit_basis: string
          updated_at: string
          updated_by: string | null
          updated_by_name: string
          valid_from: string | null
          valid_to: string | null
        }
        Insert: {
          article_id?: string | null
          basis: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          doc_name?: string
          doc_version?: string
          end_state?: string
          id?: string
          introduced_on?: string | null
          loss_type: string
          note?: string
          percent: number
          product_group?: string
          publisher?: string
          source_type: string
          stage: string
          start_state?: string
          status?: string
          tenant_id: string
          unit_basis?: string
          updated_at?: string
          updated_by?: string | null
          updated_by_name?: string
          valid_from?: string | null
          valid_to?: string | null
        }
        Update: {
          article_id?: string | null
          basis?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          doc_name?: string
          doc_version?: string
          end_state?: string
          id?: string
          introduced_on?: string | null
          loss_type?: string
          note?: string
          percent?: number
          product_group?: string
          publisher?: string
          source_type?: string
          stage?: string
          start_state?: string
          status?: string
          tenant_id?: string
          unit_basis?: string
          updated_at?: string
          updated_by?: string | null
          updated_by_name?: string
          valid_from?: string | null
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wh_waste_norms_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "wh_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_waste_norms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_waste_norms_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wh_waste_norms_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      wh_stock_batches: {
        Row: {
          article_id: string | null
          available: number | null
          batch: string | null
          expiry_date: string | null
          issued: number | null
          received: number | null
          received_date: string | null
          supplier_id: string | null
          tenant_id: string | null
          unit_price: number | null
          warehouse_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      ai_usage_take: {
        Args: {
          p_kind: string
          p_limit: number
          p_period: string
          p_tenant_id: string
        }
        Returns: number
      }
      search_chunks_scoped: {
        Args: {
          p_client_ids: string[]
          p_document_ids?: string[]
          p_lex_depth?: number
          p_match_count?: number
          p_query_embedding: string
          p_query_terms: string[]
          p_rrf_k?: number
          p_tenant_id: string
          p_vec_depth?: number
        }
        Returns: {
          chunk_id: string
          chunk_index: number
          content: string
          document_id: string
          document_title: string
          fused_score: number
          lexical_rank: number
          lexical_score: number
          page_from: number
          page_to: number
          semantic_rank: number
          similarity: number
        }[]
      }
      shared_client_id: { Args: { p_tenant_id: string }; Returns: string }
      wh_create_event_from_inbox: {
        Args: {
          p_event: Json
          p_item_id: string
          p_lines: Json
          p_materials: Json
          p_tenant_id: string
          p_user_id: string
        }
        Returns: string
      }
      wh_create_receipt: {
        Args: { p_lines: Json; p_receipt: Json; p_tenant_id: string }
        Returns: string
      }
      wh_create_receipt_from_inbox: {
        Args: {
          p_item_id: string
          p_lines: Json
          p_receipt: Json
          p_tenant_id: string
          p_user_id: string
          p_user_name: string
        }
        Returns: string
      }
      wh_create_sale_from_inbox: {
        Args: {
          p_issues: Json
          p_item_id: string
          p_lines: Json
          p_sale: Json
          p_tenant_id: string
          p_user_id: string
          p_user_name: string
        }
        Returns: string
      }
      wh_event_supply: {
        Args: { p_date: string; p_ids: string[]; p_tenant_id: string }
        Returns: {
          article_id: string
          available: number
          code: string
          expired: number
          late: number
          minimum: number
          name: string
          ordered: number
          pending: number
          unit: string
        }[]
      }
      wh_recipe_snapshot: {
        Args: { p_recipe_id: string; p_tenant_id: string }
        Returns: Json
      }
      wh_save_recipe: {
        Args: {
          p_lines: Json
          p_recipe: Json
          p_recipe_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      wh_save_recipe_v2: {
        Args: {
          p_lines: Json
          p_note: string
          p_recipe: Json
          p_recipe_id: string
          p_tenant_id: string
          p_user_id: string
          p_user_name: string
        }
        Returns: Json
      }
      wh_snapshot_recipe_version: {
        Args: {
          p_note: string
          p_recipe_id: string
          p_tenant_id: string
          p_user_id: string
          p_user_name: string
        }
        Returns: Json
      }
      wh_update_receipt: {
        Args: {
          p_lines: Json
          p_receipt: Json
          p_receipt_id: string
          p_tenant_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      document_status: "uploaded" | "processing" | "ready" | "failed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      document_status: ["uploaded", "processing", "ready", "failed"],
    },
  },
} as const
